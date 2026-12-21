import * as path from "path";
import * as resolve from "resolve";
import * as ts from "../ts";
import { CompilerOptions, TypeScriptToLuaOptions } from "../CompilerOptions";
import { normalizeSlashes } from "../utils";
import * as cliDiagnostics from "./diagnostics";
import { ParsedCommandLine, updateParsedConfigFile } from "./parse";

function findConfigFile(searchPath: string, fileExists: (fileName: string) => boolean): string | undefined {
    let dir = path.resolve(searchPath);
    while (true) {
        const candidate = normalizeSlashes(path.join(dir, "tsconfig.json"));
        if (fileExists(candidate)) {
            return candidate;
        }
        const parent = path.dirname(dir);
        if (parent === dir) {
            return undefined;
        }
        dir = parent;
    }
}

export function locateConfigFile(commandLine: ParsedCommandLine): ts.Diagnostic | string | undefined {
    const { project } = commandLine.options;
    if (!project) {
        if (commandLine.fileNames.length > 0) {
            return undefined;
        }

        const searchPath = normalizeSlashes(process.cwd());
        return findConfigFile(searchPath, ts.sys.fileExists);
    }

    if (commandLine.fileNames.length !== 0) {
        return cliDiagnostics.optionProjectCannotBeMixedWithSourceFilesOnACommandLine();
    }

    const fileOrDirectory = normalizeSlashes(path.resolve(process.cwd(), project));
    if (ts.sys.directoryExists(fileOrDirectory)) {
        const configFileName = path.posix.join(fileOrDirectory, "tsconfig.json");
        if (ts.sys.fileExists(configFileName)) {
            return configFileName;
        } else {
            return cliDiagnostics.cannotFindATsconfigJsonAtTheSpecifiedDirectory(project);
        }
    } else if (ts.sys.fileExists(fileOrDirectory)) {
        return fileOrDirectory;
    } else {
        return cliDiagnostics.theSpecifiedPathDoesNotExist(project);
    }
}

export function parseConfigFileWithSystem(
    configFileName: string,
    commandLineOptions?: CompilerOptions,
    system = ts.sys
): ParsedCommandLine {
    const absoluteConfigPath = normalizeSlashes(path.resolve(configFileName));
    const configRootDir = path.dirname(absoluteConfigPath);
    const api = ts.getSharedApi();

    let parsedConfigFile: ts.ParsedCommandLine;
    if (system === ts.sys) {
        parsedConfigFile = api.parseConfigFile(absoluteConfigPath);
    } else {
        const text = system.readFile(absoluteConfigPath);
        if (text === undefined) {
            return {
                fileNames: [],
                options: { ...commandLineOptions },
                errors: [cliDiagnostics.theSpecifiedPathDoesNotExist(configFileName)],
            };
        }
        const readResult = api.parseConfigFileTextToJson(absoluteConfigPath, text);
        if (readResult.error) {
            return {
                fileNames: [],
                options: { ...commandLineOptions },
                errors: [readResult.error],
            };
        }
        parsedConfigFile = api.parseJsonConfigFileContent(readResult.config, {
            configFileName: absoluteConfigPath as ts.RootedFilePath,
        });
    }

    if (commandLineOptions) {
        const resolvedCommandLine: CompilerOptions = { ...commandLineOptions };
        for (const key of ["outDir", "rootDir", "declarationDir"] as const) {
            const val = resolvedCommandLine[key];
            if (typeof val === "string" && val.length > 0 && !path.isAbsolute(val)) {
                resolvedCommandLine[key] = normalizeSlashes(path.resolve(configRootDir, val)) as ts.RootedDirectoryPath;
            }
        }
        parsedConfigFile.options = { ...parsedConfigFile.options, ...resolvedCommandLine };
    }
    (parsedConfigFile.options as CompilerOptions).configFilePath = absoluteConfigPath as ts.RootedFilePath;

    const cycleCache = new Set<string>();
    const extendedTstlOptions = getExtendedTstlOptions(absoluteConfigPath, configRootDir, cycleCache, system);

    const raw = (parsedConfigFile.raw ?? {}) as Record<string, any>;
    raw.tstl = Object.assign(extendedTstlOptions, raw.tstl ?? {});
    parsedConfigFile.raw = raw;

    return updateParsedConfigFile(parsedConfigFile);
}

function isRelativePath(p: string): boolean {
    return (
        p === "." ||
        p === ".." ||
        p.startsWith("./") ||
        p.startsWith("../") ||
        p.startsWith(".\\") ||
        p.startsWith("..\\")
    );
}

function resolveNpmModuleConfig(moduleName: string, configRootDir: string): string | undefined {
    try {
        return resolve.sync(moduleName, {
            basedir: configRootDir,
            extensions: [".json"],
        });
    } catch {
        try {
            return resolve.sync(`${moduleName}/tsconfig.json`, { basedir: configRootDir });
        } catch {
            return undefined;
        }
    }
}

function getExtendedTstlOptions(
    configFilePath: string,
    configRootDir: string,
    cycleCache: Set<string>,
    system: ts.System
): TypeScriptToLuaOptions {
    let absolutePath: string | undefined;
    if (path.isAbsolute(configFilePath)) {
        absolutePath = configFilePath;
    } else if (isRelativePath(configFilePath)) {
        absolutePath = path.resolve(configRootDir, configFilePath);
        if (!system.fileExists(absolutePath) && !absolutePath.endsWith(".json")) {
            const withExt = absolutePath + ".json";
            if (system.fileExists(withExt)) {
                absolutePath = withExt;
            }
        }
    } else {
        absolutePath = resolveNpmModuleConfig(configFilePath, configRootDir);
    }

    if (!absolutePath) {
        return {};
    }

    const normalizedAbsolute = normalizeSlashes(path.resolve(absolutePath));
    const newConfigRoot = path.dirname(normalizedAbsolute);

    if (cycleCache.has(normalizedAbsolute)) {
        return {};
    }

    cycleCache.add(normalizedAbsolute);
    const fileContent = system.readFile(normalizedAbsolute);
    const options: TypeScriptToLuaOptions = {};

    if (fileContent) {
        const { config: parsedConfig } = ts.parseConfigFileTextToJson(normalizedAbsolute, fileContent) as {
            config?: {
                extends?: string | string[];
                tstl?: TypeScriptToLuaOptions;
            };
        };

        if (!parsedConfig) {
            return {};
        }

        if (parsedConfig.extends) {
            if (Array.isArray(parsedConfig.extends)) {
                for (const extendedConfigFile of parsedConfig.extends) {
                    Object.assign(
                        options,
                        getExtendedTstlOptions(extendedConfigFile, newConfigRoot, cycleCache, system)
                    );
                }
            } else {
                Object.assign(options, getExtendedTstlOptions(parsedConfig.extends, newConfigRoot, cycleCache, system));
            }
        }

        if (parsedConfig.tstl) {
            Object.assign(options, parsedConfig.tstl);
        }
    }

    return options;
}

export function createConfigFileUpdater(
    optionsToExtend: CompilerOptions
): (options: CompilerOptions) => ts.Diagnostic[] {
    let configFileContent: string | undefined;
    let lastParsedConfigFile: ParsedCommandLine;
    return options => {
        const configFilePath = options.configFilePath;
        if (!configFilePath) return [];

        const newContent = ts.sys.readFile(configFilePath);
        if (configFileContent !== newContent) {
            configFileContent = newContent;
            lastParsedConfigFile = parseConfigFileWithSystem(configFilePath, optionsToExtend, ts.sys);
        }

        Object.assign(options, lastParsedConfigFile.options);
        return lastParsedConfigFile.errors;
    };
}
