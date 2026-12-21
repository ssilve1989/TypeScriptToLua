import * as fs from "fs";
import * as path from "path";
import * as ts from "../ts";
import { CompilerOptions } from "../CompilerOptions";
import * as performance from "../measure-performance";
import * as cliDiagnostics from "./diagnostics";
import { parseConfigFileWithSystem } from "./tsconfig";
import { Transpiler } from "../transpilation";

export type WatchBuildState = "idle" | "building" | "pendingRebuild" | "closed";

export interface WatchController {
    close(): void;
    triggerRebuild(): void;
    getState(): WatchBuildState;
}

export interface WatchRunOptions {
    configFileName?: string;
    rootFiles?: string[];
    options: CompilerOptions;
    reportDiagnostic: ts.DiagnosticReporter;
    reportWatchStatus: ts.WatchStatusReporter;
    onPerformanceReport?: () => void;
}

export function startWatchProgram(runOptions: WatchRunOptions): WatchController {
    const {
        configFileName,
        rootFiles,
        options: baseOptions,
        reportDiagnostic,
        reportWatchStatus,
        onPerformanceReport,
    } = runOptions;
    const transpiler = new Transpiler();
    const watchers = new Map<string, fs.FSWatcher>();
    let state: WatchBuildState = "idle";
    let currentProgram: ts.Program | undefined;
    let debounceTimer: NodeJS.Timeout | undefined;
    // Files the last build wrote. Their change events must not start a new build.
    let emittedFiles = new Set<string>();

    // Maps each watched directory to whether the watch is recursive.
    function updateWatchedDirs(dirs: Map<string, boolean>): void {
        if (state === "closed") return;
        const keyOf = (dir: string, recursive: boolean) => `${recursive}:${dir}`;
        const wanted = new Set([...dirs].map(([dir, recursive]) => keyOf(dir, recursive)));
        for (const [key, watcher] of watchers) {
            if (!wanted.has(key)) {
                watcher.close();
                watchers.delete(key);
            }
        }

        for (const [dir, recursive] of dirs) {
            const key = keyOf(dir, recursive);
            if (watchers.has(key)) continue;
            try {
                const watcher = fs.watch(dir, { recursive }, (_eventType, filename) => {
                    if (!filename) return scheduleRebuild();
                    const file = path.resolve(dir, String(filename));
                    if (
                        /\.(ts|tsx|json)$/i.test(file) &&
                        !emittedFiles.has(file) &&
                        !file.split(path.sep).includes("node_modules")
                    ) {
                        scheduleRebuild();
                    }
                });
                watchers.set(key, watcher);
            } catch {
                // Directory may not be watchable
            }
        }
    }

    function isInside(file: string, dirs: Map<string, boolean>): boolean {
        for (const [dir, recursive] of dirs) {
            const relative = path.relative(dir, file);
            if (recursive && !relative.startsWith("..") && !path.isAbsolute(relative)) return true;
        }
        return false;
    }

    function runBuild(): void {
        if (state === "closed") return;
        state = "building";

        if (currentProgram) {
            ts.disposeProgram(currentProgram);
            currentProgram = undefined;
        }

        const dirs = new Map<string, boolean>();
        if (configFileName) dirs.set(path.dirname(path.resolve(configFileName)), false);
        for (const f of rootFiles ?? []) dirs.set(path.dirname(path.resolve(f)), false);

        try {
            let files: string[];
            let options: CompilerOptions;
            let configDiagnostics: ts.Diagnostic[] = [];
            let projectReferences: readonly ts.ProjectReference[] | undefined;

            if (configFileName) {
                const parsed = parseConfigFileWithSystem(configFileName, baseOptions);
                files = parsed.fileNames;
                options = parsed.options;
                configDiagnostics = [...parsed.errors];
                projectReferences = parsed.projectReferences;
                for (const f of parsed.configFiles ?? []) dirs.set(path.dirname(f), false);
                // Watch include roots recursively so new files in new subdirectories start a build.
                const raw = (parsed.raw ?? {}) as { include?: string[]; files?: string[] };
                for (const pattern of raw.include ?? (raw.files ? [] : ["**/*"])) {
                    const segments = pattern.split(/[\\/]/);
                    const wildcard = segments.findIndex(segment => /[*?]/.test(segment));
                    const root = path.resolve(
                        path.dirname(path.resolve(configFileName)),
                        ...(wildcard < 0 ? segments : segments.slice(0, wildcard))
                    );
                    dirs.set(root, true);
                }
            } else {
                files = rootFiles ?? [];
                options = { ...baseOptions };
            }

            if (options.measurePerformance) performance.enableMeasurement();

            const program = ts.createProgram(files, options, { projectReferences });
            if ((state as WatchBuildState) === "closed") {
                ts.disposeProgram(program);
                return;
            }
            currentProgram = program;

            for (const sourceFile of ts.getProgramSourceFiles(program)) {
                const file = path.resolve(sourceFile.fileName);
                // shortcut: changes inside node_modules are not watched, watch them if users need it.
                if (!file.split(path.sep).includes("node_modules") && !isInside(file, dirs)) {
                    dirs.set(path.dirname(file), false);
                }
            }

            const preEmitDiagnostics = ts.getPreEmitDiagnostics(program);
            const emitted = new Set<string>();
            emittedFiles = emitted;
            const { diagnostics: emitDiagnostics } = transpiler.emit({
                program,
                writeFile(fileName, text, writeByteOrderMark) {
                    emitted.add(path.resolve(fileName));
                    ts.sys.writeFile(fileName, text, writeByteOrderMark);
                },
            });

            const diagnostics = ts.sortAndDeduplicateDiagnostics([
                ...configDiagnostics,
                ...preEmitDiagnostics,
                ...emitDiagnostics,
            ]);

            diagnostics.forEach(reportDiagnostic);
            onPerformanceReport?.();

            const errorCount = diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length;
            reportWatchStatus(cliDiagnostics.watchErrorSummary(errorCount), ts.sys.newLine, options, errorCount);
        } catch (error) {
            // A failed build must not stop watch mode. Report it and wait for the next change.
            console.error(error);
            reportWatchStatus(cliDiagnostics.watchErrorSummary(1), ts.sys.newLine, baseOptions, 1);
        } finally {
            updateWatchedDirs(dirs);
            if ((state as WatchBuildState) === "pendingRebuild") {
                state = "idle";
                runBuild();
            } else if ((state as WatchBuildState) !== "closed") {
                state = "idle";
            }
        }
    }

    function scheduleRebuild(): void {
        if (state === "closed") return;
        if (state === "building" || state === "pendingRebuild") {
            state = "pendingRebuild";
            return;
        }
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
            debounceTimer = undefined;
            if (state === "idle") {
                runBuild();
            } else if (state === "building") {
                state = "pendingRebuild";
            }
        }, 100);
    }

    runBuild();

    return {
        close() {
            state = "closed";
            if (debounceTimer) {
                clearTimeout(debounceTimer);
                debounceTimer = undefined;
            }
            for (const watcher of watchers.values()) {
                watcher.close();
            }
            watchers.clear();
            if (currentProgram) {
                ts.disposeProgram(currentProgram);
                currentProgram = undefined;
            }
        },
        triggerRebuild() {
            scheduleRebuild();
        },
        getState() {
            return state;
        },
    };
}
