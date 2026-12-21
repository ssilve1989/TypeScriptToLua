import * as ts from "../ts";
import * as cliDiagnostics from "../cli/diagnostics";
import { CompilerOptions, TransformerImport } from "../CompilerOptions";
import * as diagnosticFactories from "./diagnostics";
import { getConfigDirectory, resolvePlugin } from "./utils";

export function loadTransformersFromOptions(
    program: ts.Program,
    diagnostics: ts.Diagnostic[]
): Required<ts.CustomTransformers> {
    const customTransformers: Required<ts.CustomTransformers> = {
        before: [],
        after: [],
        afterDeclarations: [],
    };

    const options = program.getCompilerOptions() as CompilerOptions;
    if (options.plugins) {
        for (const [index, transformerImport] of options.plugins.entries()) {
            if (!("transform" in transformerImport)) continue;
            const typedImport = transformerImport as TransformerImport;
            const optionName = `compilerOptions.plugins[${index}]`;

            const { error: resolveError, result: factory } = resolvePlugin(
                "transformer",
                `${optionName}.transform`,
                getConfigDirectory(options),
                typedImport.transform,
                typedImport.import
            );

            if (resolveError) diagnostics.push(resolveError);
            if (factory === undefined) continue;

            const { error: loadError, transformer } = loadTransformer(optionName, program, factory, typedImport);
            if (loadError) diagnostics.push(loadError);
            if (transformer === undefined) continue;

            if (transformer.before) {
                customTransformers.before.push(transformer.before);
            }

            if (transformer.after) {
                customTransformers.after.push(transformer.after);
            }

            if (transformer.afterDeclarations) {
                customTransformers.afterDeclarations.push(transformer.afterDeclarations);
            }
        }
    }

    return customTransformers;
}

export function applyCustomTransformers(
    sourceFile: ts.SourceFile,
    program: ts.Program,
    transformers: ReadonlyArray<ts.TransformerFactory<ts.SourceFile> | ts.CustomTransformerFactory>
): ts.SourceFile {
    if (transformers.length === 0) return sourceFile;

    const options = program.getCompilerOptions();
    const context = {
        factory: ts.factory,
        getCompilerOptions: () => options,
        startLexicalEnvironment() {},
        suspendLexicalEnvironment() {},
        resumeLexicalEnvironment() {},
        endLexicalEnvironment() {
            return undefined;
        },
        hoistFunctionDeclaration() {},
        hoistVariableDeclaration() {},
        requestEmitHelper() {},
        readEmitHelpers() {
            return undefined;
        },
        enableEmitNotification() {},
        isEmitNotificationEnabled() {
            return false;
        },
        enableSubstitution() {},
        isSubstitutionEnabled() {
            return false;
        },
        onSubstituteNode(_hint: number, node: ts.Node) {
            return node;
        },
        onEmitNode(_hint: number, node: ts.Node, emitCallback: (hint: number, node: ts.Node) => void) {
            emitCallback(_hint, node);
        },
    } as unknown as ts.TransformationContext;

    let current = sourceFile;
    for (const factory of transformers) {
        const result = factory(context);
        if (typeof result === "function") {
            current = result(current);
        } else if (result && typeof result.transformSourceFile === "function") {
            current = result.transformSourceFile(current);
        }
    }
    if (current !== sourceFile) {
        ts.linkSyntheticParents(current);
    }
    return current;
}

// The native declaration emit returns text only, so we parse it, transform it and print it again.
// shortcut: the .d.ts.map is not updated, so it can be wrong after a transformer changes the file.
export function applyDeclarationTransformers(
    fileName: string,
    text: string,
    program: ts.Program,
    transformers: ReadonlyArray<ts.TransformerFactory<ts.SourceFile> | ts.CustomTransformerFactory>
): string {
    if (transformers.length === 0) return text;

    const api = ts.getSharedApi();
    const retained = api.createSourceFile(fileName, text);
    try {
        const result = applyCustomTransformers(retained.sourceFile, program, transformers);
        return result === retained.sourceFile ? text : api.printer.printFile(result);
    } finally {
        retained.dispose();
    }
}

export function stripParenthesisExpressions(sourceFile: ts.SourceFile): ts.SourceFile {
    function unwrapParentheses(node: ts.Expression): ts.Expression {
        while (ts.isParenthesizedExpression(node) && !ts.isOptionalChain(node.expression)) {
            node = node.expression;
        }
        return node;
    }
    function visit(node: ts.Node): ts.Node {
        if (ts.isCallExpression(node)) {
            return ts.factory.updateCallExpression(
                node,
                unwrapParentheses(node.expression),
                node.typeArguments,
                node.arguments
            );
        } else if (ts.isVoidExpression(node)) {
            return ts.factory.updateVoidExpression(node, unwrapParentheses(node.expression));
        } else if (ts.isDeleteExpression(node)) {
            return ts.factory.updateDeleteExpression(node, unwrapParentheses(node.expression));
        }

        return ts.visitEachChild(node, visit);
    }
    return ts.visitEachChild(sourceFile, visit);
}

type ProgramTransformerFactory = (program: ts.Program, options: Record<string, any>) => Transformer;
type ConfigTransformerFactory = (options: Record<string, any>) => Transformer;
type CompilerOptionsTransformerFactory = (
    compilerOptions: CompilerOptions,
    options: Record<string, any>
) => Transformer;
type TypeCheckerTransformerFactory = (typeChecker: ts.TypeChecker, options: Record<string, any>) => Transformer;
type RawTransformerFactory = Transformer;

type Transformer = GroupTransformer | ts.TransformerFactory<ts.SourceFile>;
interface GroupTransformer {
    before?: ts.TransformerFactory<ts.SourceFile>;
    after?: ts.TransformerFactory<ts.SourceFile>;
    afterDeclarations?: ts.TransformerFactory<ts.SourceFile>;
}

function loadTransformer(
    optionPath: string,
    program: ts.Program,
    factory: unknown,
    { transform, after = false, afterDeclarations = false, type = "program", ...extraOptions }: TransformerImport
): { error?: ts.Diagnostic; transformer?: GroupTransformer } {
    let transformer: Transformer;
    switch (type) {
        case "program":
            const programWithCompat = Object.create(program, {
                getTypeChecker: { value: () => ts.wrapChecker(program.getProject().checker) },
            });
            transformer = (factory as ProgramTransformerFactory)(programWithCompat, extraOptions);
            break;
        case "config":
            transformer = (factory as ConfigTransformerFactory)(extraOptions);
            break;
        case "checker":
            transformer = (factory as TypeCheckerTransformerFactory)(
                ts.wrapChecker(program.getProject().checker),
                extraOptions
            );
            break;
        case "raw":
            transformer = factory as RawTransformerFactory;
            break;
        case "compilerOptions":
            transformer = (factory as CompilerOptionsTransformerFactory)(program.getCompilerOptions(), extraOptions);
            break;
        default: {
            const optionName = `--${optionPath}.type`;
            return { error: cliDiagnostics.argumentForOptionMustBe(optionName, "program") };
        }
    }

    if (typeof after !== "boolean") {
        const optionName = `${optionPath}.after`;
        return { error: cliDiagnostics.compilerOptionRequiresAValueOfType(optionName, "boolean") };
    }

    if (typeof afterDeclarations !== "boolean") {
        const optionName = `${optionPath}.afterDeclarations`;
        return { error: cliDiagnostics.compilerOptionRequiresAValueOfType(optionName, "boolean") };
    }

    if (typeof transformer === "function") {
        let wrappedTransformer: GroupTransformer;

        if (after) {
            wrappedTransformer = { after: transformer };
        } else if (afterDeclarations) {
            wrappedTransformer = {
                afterDeclarations: transformer,
            };
        } else {
            wrappedTransformer = { before: transformer };
        }

        return { transformer: wrappedTransformer };
    } else {
        const isValidGroupTransformer =
            typeof transformer === "object" &&
            (transformer.before ?? transformer.after ?? transformer.afterDeclarations) !== undefined;

        if (!isValidGroupTransformer) {
            return { error: diagnosticFactories.transformerShouldBeATsTransformerFactory(transform) };
        }
    }

    return { transformer };
}
