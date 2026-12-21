import * as fs from "fs";
import * as path from "path";
import { createFileSystemWithLib } from "typescript/fs";
import * as ts from "../ts";
import { parseConfigFileWithSystem } from "../cli/tsconfig";
import { CompilerOptions } from "../CompilerOptions";
import { normalizeSlashes } from "../utils";
import { createEmitOutputCollector, TranspiledFile } from "./output-collector";
import { EmitResult, Transpiler } from "./transpiler";

export { Plugin } from "./plugins";
export * from "./transpile";
export * from "./transpiler";
export { EmitHost } from "./utils";
export { TranspiledFile };

export function transpileFiles(
    rootNames: string[],
    options: CompilerOptions = {},
    writeFile?: ts.WriteFileCallback
): EmitResult {
    const program = ts.createProgram(rootNames, options);
    try {
        const preEmitDiagnostics = ts.getPreEmitDiagnostics(program);
        const { diagnostics: transpileDiagnostics, emitSkipped } = new Transpiler().emit({ program, writeFile });
        const diagnostics = ts.sortAndDeduplicateDiagnostics([...preEmitDiagnostics, ...transpileDiagnostics]);

        return { diagnostics: [...diagnostics], emitSkipped };
    } finally {
        ts.disposeProgram(program);
    }
}

export function transpileProject(
    configFileName: string,
    optionsToExtend?: CompilerOptions,
    writeFile?: ts.WriteFileCallback
): EmitResult {
    const parseResult = parseConfigFileWithSystem(configFileName, optionsToExtend);
    if (parseResult.errors.length > 0) {
        return { diagnostics: parseResult.errors, emitSkipped: true };
    }

    return transpileFiles(parseResult.fileNames, parseResult.options, writeFile);
}

const VIRTUAL_ROOT = "/";
let cachedLanguageExtensionsContent: string | undefined;

function getLanguageExtensionsContent(): string | undefined {
    if (cachedLanguageExtensionsContent !== undefined) return cachedLanguageExtensionsContent;
    const candidates = [
        path.resolve(__dirname, "../../language-extensions/index.d.ts"),
        path.resolve(process.cwd(), "language-extensions/index.d.ts"),
    ];
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            cachedLanguageExtensionsContent = fs.readFileSync(candidate, "utf8");
            return cachedLanguageExtensionsContent;
        }
    }
    try {
        const pkgPath = require.resolve("@typescript-to-lua/language-extensions/index.d.ts");
        cachedLanguageExtensionsContent = fs.readFileSync(pkgPath, "utf8");
        return cachedLanguageExtensionsContent;
    } catch {
        return undefined;
    }
}

/** @internal */
export function createVirtualProgram(input: Record<string, string>, options: CompilerOptions = {}): ts.Program {
    const api = ts.getSharedApi();
    const entries: Array<[string, string]> = [];
    const rootFiles: string[] = [];

    for (const [filePath, content] of Object.entries(input)) {
        const norm = normalizeSlashes(filePath);
        const rooted = norm.startsWith("/") ? norm : `/${norm}`;
        entries.push([rooted, content]);
        rootFiles.push(rooted);
    }

    const virtualOptions: Record<string, unknown> = { ...options };
    if (typeof virtualOptions.rootDir === "string" && !path.isAbsolute(virtualOptions.rootDir)) {
        virtualOptions.rootDir = path.posix.join("/", normalizeSlashes(virtualOptions.rootDir));
    }
    if (typeof virtualOptions.outDir === "string" && !path.isAbsolute(virtualOptions.outDir)) {
        if (typeof virtualOptions.configFilePath === "string") {
            virtualOptions.outDir = normalizeSlashes(
                path.resolve(path.dirname(virtualOptions.configFilePath), virtualOptions.outDir)
            );
        } else {
            virtualOptions.outDir = path.posix.join("/", normalizeSlashes(virtualOptions.outDir));
        }
    }
    if (virtualOptions.paths && !virtualOptions.pathsBasePath) {
        virtualOptions.pathsBasePath = VIRTUAL_ROOT;
    }
    if (Array.isArray(virtualOptions.types)) {
        const newTypes: string[] = [];
        for (const t of virtualOptions.types as string[]) {
            if (t.includes("language-extensions")) {
                const content = getLanguageExtensionsContent();
                if (content !== undefined) {
                    const extPath = "/language-extensions/index.d.ts";
                    entries.push([extPath, content]);
                    rootFiles.push(extPath);
                    continue;
                }
            }
            newTypes.push(t);
        }
        virtualOptions.types = newTypes;
    }

    const fileSystem = createFileSystemWithLib(entries);
    const snapshot = api.createSnapshot({
        fileSystem,
        createPrograms: [{ rootFiles, compilerOptions: virtualOptions as ts.RawCompilerOptions }],
    });
    const project = snapshot.getProjects()[0];
    if (!project) {
        snapshot.dispose();
        throw new Error("Failed to create virtual TypeScript program");
    }
    ts.markVirtualProgram(project.program);
    ts.attachCustomCompilerOptions(project.program, options as Record<string, unknown>);
    ts.registerProgramSnapshot(project.program, snapshot);
    return project.program;
}

export interface TranspileVirtualProjectResult {
    diagnostics: ts.Diagnostic[];
    transpiledFiles: TranspiledFile[];
}

export function transpileVirtualProject(
    files: Record<string, string>,
    options: CompilerOptions = {}
): TranspileVirtualProjectResult {
    const program = createVirtualProgram(files, options);
    try {
        const preEmitDiagnostics = ts.getPreEmitDiagnostics(program);
        const collector = createEmitOutputCollector();
        const { diagnostics: transpileDiagnostics } = new Transpiler().emit({
            program,
            writeFile: collector.writeFile,
        });
        const diagnostics = ts.sortAndDeduplicateDiagnostics([...preEmitDiagnostics, ...transpileDiagnostics]);

        const hasAbsoluteOutDir = typeof options.outDir === "string" && path.isAbsolute(options.outDir);
        if (!hasAbsoluteOutDir) {
            for (const f of collector.files) {
                if (f.outPath.startsWith(VIRTUAL_ROOT)) {
                    f.outPath = f.outPath.slice(VIRTUAL_ROOT.length);
                }
            }
        }

        return { diagnostics: [...diagnostics], transpiledFiles: collector.files };
    } finally {
        ts.disposeProgram(program);
    }
}

export interface TranspileStringResult {
    diagnostics: ts.Diagnostic[];
    file?: TranspiledFile;
}

export function transpileString(main: string, options: CompilerOptions = {}): TranspileStringResult {
    const { diagnostics, transpiledFiles } = transpileVirtualProject({ "main.ts": main }, options);
    return {
        diagnostics,
        file: transpiledFiles.find(({ sourceFiles }) =>
            sourceFiles.some(
                f => f.fileName === "main.ts" || f.fileName === "/main.ts" || f.fileName.endsWith("/main.ts")
            )
        ),
    };
}
