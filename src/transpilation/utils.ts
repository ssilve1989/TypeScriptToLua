import * as path from "path";
import * as resolve from "resolve";
import { SourceNode } from "source-map";
import * as ts from "../ts";
// TODO: Don't depend on CLI?
import * as cliDiagnostics from "../cli/diagnostics";
import * as lua from "../LuaAST";
import * as diagnosticFactories from "./diagnostics";

export interface EmitHost {
    directoryExists(path: string): boolean;
    fileExists(path: string): boolean;
    getCurrentDirectory(): string;
    readFile(path: string): string | undefined;
    writeFile: ts.WriteFileCallback;
}

interface BaseFile {
    code: string;
    sourceMap?: string;
    sourceFiles?: ts.SourceFile[];
}

export interface ProcessedFile extends BaseFile {
    fileName: string;
    luaAst?: lua.File;
    sourceMapNode?: SourceNode;
}

export interface EmitFile extends BaseFile {
    outputPath: string;
}

export const getConfigDirectory = (options: ts.CompilerOptions) =>
    options.configFilePath ? path.dirname(options.configFilePath) : process.cwd();

export function resolvePlugin(
    kind: string,
    optionName: string,
    basedir: string,
    query: unknown,
    importName = "default"
): { error?: ts.Diagnostic; result?: unknown } {
    if (typeof query !== "string") {
        return { error: cliDiagnostics.compilerOptionRequiresAValueOfType(optionName, "string") };
    }

    const isModuleNotFoundError = (error: any) => error.code === "MODULE_NOT_FOUND";

    let resolved: string;
    try {
        resolved = resolve.sync(query, { basedir, extensions: [".js", ".ts", ".tsx"] });
    } catch (err) {
        if (!isModuleNotFoundError(err)) throw err;
        return { error: diagnosticFactories.couldNotResolveFrom(kind, query, basedir) };
    }

    let commonjsModule: any;
    try {
        // Node 26 loads .ts files natively when they use only erasable TypeScript syntax.
        commonjsModule = require(resolved);
    } catch (err) {
        if (resolved.endsWith(".ts") || resolved.endsWith(".tsx")) {
            return { error: diagnosticFactories.toLoadItShouldBeTranspiled(kind, query) };
        }
        throw err;
    }
    // Node loads ES modules (such as .ts files with import/export) as namespace objects without __esModule.
    const isModule = commonjsModule[Symbol.toStringTag] === "Module" || commonjsModule.__esModule;
    const factoryModule = isModule ? commonjsModule : { default: commonjsModule };
    const result = factoryModule[importName];
    if (result === undefined) {
        return { error: diagnosticFactories.shouldHaveAExport(kind, query, importName) };
    }

    return { result };
}
