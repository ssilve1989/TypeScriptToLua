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

    function updateWatchedDirs(files: readonly string[]): void {
        if (state === "closed") return;
        const dirs = new Set<string>();
        if (configFileName) dirs.add(path.dirname(path.resolve(configFileName)));
        for (const f of files) {
            dirs.add(path.dirname(path.resolve(f)));
        }

        for (const [dir, watcher] of watchers) {
            if (!dirs.has(dir)) {
                watcher.close();
                watchers.delete(dir);
            }
        }

        for (const dir of dirs) {
            if (watchers.has(dir)) continue;
            try {
                const watcher = fs.watch(dir, (_eventType, filename) => {
                    if (!filename || /\.(ts|tsx|json)$/i.test(String(filename))) {
                        scheduleRebuild();
                    }
                });
                watchers.set(dir, watcher);
            } catch {
                // Directory may not be watchable
            }
        }
    }

    function runBuild(): void {
        if (state === "closed") return;
        state = "building";

        if (currentProgram) {
            ts.disposeProgram(currentProgram);
            currentProgram = undefined;
        }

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
            } else {
                files = rootFiles ?? [];
                options = { ...baseOptions };
            }

            if (options.measurePerformance) performance.enableMeasurement();

            updateWatchedDirs(files);

            const program = ts.createProgram(files, options, { projectReferences });
            if ((state as WatchBuildState) === "closed") {
                ts.disposeProgram(program);
                return;
            }
            currentProgram = program;

            const preEmitDiagnostics = ts.getPreEmitDiagnostics(program);
            const { diagnostics: emitDiagnostics } = transpiler.emit({ program });

            const diagnostics = ts.sortAndDeduplicateDiagnostics([
                ...configDiagnostics,
                ...preEmitDiagnostics,
                ...emitDiagnostics,
            ]);

            diagnostics.forEach(reportDiagnostic);
            onPerformanceReport?.();

            const errorCount = diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length;
            reportWatchStatus(cliDiagnostics.watchErrorSummary(errorCount), ts.sys.newLine, options, errorCount);
        } finally {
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
