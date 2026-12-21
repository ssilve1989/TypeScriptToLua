import * as path from "path";
import * as ts from "../ts";
import { CompilerOptions, validateOptions } from "../CompilerOptions";
import { createPrinter } from "../LuaPrinter";
import { createVisitorMap, transformSourceFile } from "../transformation";
import { isNonNull } from "../utils";
import { Plugin } from "./plugins";
import { applyCustomTransformers, applyDeclarationTransformers, loadTransformersFromOptions } from "./transformers";
import { EmitHost, ProcessedFile } from "./utils";
import * as performance from "../measure-performance";

export interface TranspileOptions {
    program: ts.Program;
    sourceFiles?: ts.SourceFile[];
    customTransformers?: ts.CustomTransformers;
    plugins?: Plugin[];
}

export interface TranspileResult {
    diagnostics: ts.Diagnostic[];
    transpiledFiles: ProcessedFile[];
}

export function getProgramTranspileResult(
    emitHost: EmitHost,
    writeFileResult: ts.WriteFileCallback,
    { program, sourceFiles: targetSourceFiles, customTransformers = {}, plugins = [] }: TranspileOptions
): TranspileResult {
    performance.startSection("beforeTransform");

    const options = program.getCompilerOptions() as CompilerOptions;

    if (options.tstlVerbose) {
        console.log("Parsing project settings");
    }

    const diagnostics = validateOptions(options);
    const transformersFromOptions = loadTransformersFromOptions(program, diagnostics);
    // Same order as upstream getTransformers.
    const customSourceTransformers = [
        ...(customTransformers.before ?? []),
        ...transformersFromOptions.before,
        ...transformersFromOptions.after,
        ...(customTransformers.after ?? []),
    ];
    const declarationTransformers = [
        ...transformersFromOptions.afterDeclarations,
        ...(customTransformers.afterDeclarations ?? []),
    ];

    const transpiledFiles: ProcessedFile[] = [];

    if (options.noEmitOnError) {
        const preEmitDiagnostics = [
            ...diagnostics,
            ...program.getProgramDiagnostics(),
            ...program.getGlobalDiagnostics(),
        ];

        if (targetSourceFiles) {
            for (const sourceFile of targetSourceFiles) {
                preEmitDiagnostics.push(...program.getSyntacticDiagnostics(sourceFile.fileName));
                preEmitDiagnostics.push(...program.getSemanticDiagnostics(sourceFile.fileName));
            }
        } else {
            preEmitDiagnostics.push(...program.getSyntacticDiagnostics());
            preEmitDiagnostics.push(...program.getSemanticDiagnostics());
        }

        if (preEmitDiagnostics.length === 0 && (options.declaration || options.composite)) {
            preEmitDiagnostics.push(...program.getDeclarationDiagnostics());
        }

        if (preEmitDiagnostics.length > 0) {
            performance.endSection("beforeTransform");
            return { diagnostics: preEmitDiagnostics, transpiledFiles };
        }
    }

    for (const plugin of plugins) {
        if (plugin.beforeTransform) {
            const pluginDiagnostics = plugin.beforeTransform(program, options, emitHost) ?? [];
            diagnostics.push(...pluginDiagnostics);
        }
    }

    const visitorMap = createVisitorMap(plugins.map(p => p.visitors).filter(isNonNull));
    const printer = createPrinter(plugins.map(p => p.printer).filter(isNonNull));

    const processSourceFile = (sourceFile: ts.SourceFile) => {
        if (options.tstlVerbose) {
            console.log(`Transforming ${sourceFile.fileName}`);
        }

        performance.startSection("transpile");

        const transformedSourceFile = applyCustomTransformers(sourceFile, program, customSourceTransformers);
        const { file, diagnostics: transformDiagnostics } = transformSourceFile(
            program,
            transformedSourceFile,
            visitorMap
        );
        diagnostics.push(...transformDiagnostics);

        performance.endSection("transpile");

        if (!options.noEmit && !options.emitDeclarationOnly) {
            performance.startSection("print");
            if (options.tstlVerbose) {
                console.log(`Printing ${sourceFile.fileName}`);
            }

            const printResult = printer(program, emitHost, sourceFile.fileName, file);
            transpiledFiles.push({
                sourceFiles: [sourceFile],
                fileName: path.normalize(sourceFile.fileName),
                luaAst: file,
                ...printResult,
            });
            performance.endSection("print");
        }
    };

    const isEmittableSourceFile = (sourceFile: ts.SourceFile) =>
        !sourceFile.isDeclarationFile &&
        !program.isSourceFileDefaultLibrary(sourceFile) &&
        !program.isSourceFileFromExternalLibrary(sourceFile);

    const filesToProcess = targetSourceFiles ?? ts.getProgramSourceFiles(program).filter(isEmittableSourceFile);

    performance.endSection("beforeTransform");

    const declarationTargets: string[] = [];
    for (const file of filesToProcess) {
        const isJson = (file.flags & ts.NodeFlags.JsonFile) !== 0;
        if (isJson) {
            if (!options.emitDeclarationOnly) {
                processSourceFile(file);
            }
        } else {
            processSourceFile(file);
            if ((options.declaration || options.composite) && !options.noEmit) {
                declarationTargets.push(file.fileName);
            }
        }
    }

    if (declarationTargets.length > 0) {
        const declEmit = program.getDeclarationEmit(declarationTargets);
        diagnostics.push(...declEmit.diagnostics);
        const emitBOM = options.emitBOM ?? false;
        for (const [fileName, outputFile] of declEmit.outputFiles) {
            const isDeclaration = fileName.endsWith(".d.ts");
            const declarationText = isDeclaration
                ? applyDeclarationTransformers(fileName, outputFile.text, program, declarationTransformers)
                : outputFile.text;
            const text =
                options.noImplicitSelf && isDeclaration ? `/** @noSelfInFile */\n${declarationText}` : declarationText;
            const sf = outputFile.sourceFileName ? program.getSourceFile(outputFile.sourceFileName) : undefined;
            writeFileResult(fileName, text, emitBOM, undefined, sf ? [sf] : undefined);
        }
    }

    performance.startSection("afterPrint");
    for (const plugin of plugins) {
        if (plugin.afterPrint) {
            const pluginDiagnostics = plugin.afterPrint(program, options, emitHost, transpiledFiles) ?? [];
            diagnostics.push(...pluginDiagnostics);
        }
    }
    performance.endSection("afterPrint");

    return { diagnostics, transpiledFiles };
}
