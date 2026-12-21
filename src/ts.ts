import * as path from "path";
import * as ast from "typescript/ast";
import * as sync from "typescript/sync";
import * as api from "./ts-api";

export * from "typescript/ast";
export {
    API,
    BuildOrchestrator,
    CheckFlags,
    Checker,
    Checker as TypeChecker,
    CompletionItemKind,
    DiagnosticCategory,
    ElementFlags,
    EmitFlags,
    EmitOnly,
    flattenDiagnosticMessage,
    formatDiagnostics,
    formatDiagnosticsWithColorAndContext,
    getSymbol,
    IndexKind,
    isBigIntLiteralType,
    isBooleanLiteralType,
    isClassOrInterfaceType,
    isConditionalType,
    isErrorType,
    isIndexedAccessType,
    isIndexType,
    isIntersectionType,
    isIntrinsicType,
    isLiteralType,
    isNumberLiteralType,
    isObjectType,
    isRemoteNode,
    isStringLiteralType,
    isStringMappingType,
    isSubstitutionType,
    isTemplateLiteralType,
    isTupleType,
    isTupleTypeTarget,
    isTypeParameter,
    isTypeReference,
    isUnionType,
    isUniqueESSymbolType,
    JsxEmit,
    LanguageService,
    ModifierFlags,
    ModuleDetectionKind,
    ModuleKind,
    ModuleResolutionKind,
    ModuleResolver,
    NewLineKind,
    NodeBuilderFlags,
    NodeHandle,
    ObjectFlags,
    Printer,
    Program,
    Project,
    ScriptKind,
    ScriptTarget,
    Signature,
    SignatureFlags,
    SignatureKind,
    Snapshot,
    sortAndDeduplicateDiagnostics,
    Symbol,
    SymbolFlags,
    SymbolFormatFlags,
    SymbolOwnerKind,
    TypeFlags,
    TypeFormatFlags,
    TypePredicateKind,
} from "typescript/sync";

export type {
    APIOptions,
    CompilerOptions,
    Diagnostic,
    EmitOutput,
    EmitOutputFile,
    EmitResult,
    FormatDiagnosticsHost,
    IndexInfo,
    InterfaceType,
    IntersectionType,
    IntrinsicType,
    JSDocTagInfo,
    LiteralType,
    NumberLiteralType,
    ObjectType,
    ParsedCommandLine,
    PluginImport,
    ProjectReference,
    RawCompilerOptions,
    StringLiteralType,
    TupleType,
    TupleTypeReference,
    Type,
    TypeParameter,
    TypePredicate,
    TypeReference,
    UnionOrIntersectionType,
    UnionType,
} from "typescript/sync";

export type {
    MethodSignatureDeclaration as MethodSignature,
    PropertySignatureDeclaration as PropertySignature,
} from "typescript/ast";

export {
    closeSharedApi,
    createDiagnostic,
    createEmitResolver,
    createProgram,
    disposeProgram,
    ExitStatus,
    getApiLifecycleState,
    getCommonSourceDirectory,
    getContextualTypeForObjectLiteralElement,
    getDecorators,
    getElementTypeOfArrayType,
    getModifiers,
    getPreEmitDiagnostics,
    getProgramConfigPath,
    getSharedApi,
    getSignatureDeclaration,
    getSymbolDeclarations,
    getSymbolValueDeclaration,
    isAccessor,
    isClassLike,
    isGetAccessor,
    isMethodSignature,
    isPropertySignature,
    isSetAccessor,
    registerProgramSnapshot,
    setProgramConfigPath,
    displayPartsToString,
    getProgramSourceFiles,
    isImportClauseTypeOnly,
    isOuterExpression,
    OuterExpressionKinds,
    skipOuterExpressions,
    sys,
    wrapChecker,
    linkSyntheticParents,
    attachCustomCompilerOptions,
    markVirtualProgram,
    isVirtualProgram,
} from "./ts-api";

export type { ApiLifecycleState, EmitResolver, System, WriteFileCallback } from "./ts-api";

export const factory = {
    ...ast.factory,
    createThis(): ast.ThisExpression {
        return ast.factory.createKeywordExpression(ast.SyntaxKind.ThisKeyword);
    },
    createSuper(): ast.SuperExpression {
        return ast.factory.createKeywordExpression(ast.SyntaxKind.SuperKeyword);
    },
    createNull(): ast.NullLiteral {
        return ast.factory.createKeywordExpression(ast.SyntaxKind.NullKeyword);
    },
    createTrue(): ast.TrueLiteral {
        return ast.factory.createKeywordExpression(ast.SyntaxKind.TrueKeyword);
    },
    createFalse(): ast.FalseLiteral {
        return ast.factory.createKeywordExpression(ast.SyntaxKind.FalseKeyword);
    },
    createModifier<TKind extends ast.ModifierSyntaxKind>(kind: TKind): ast.ModifierToken<TKind> {
        return ast.factory.createToken(kind) as ast.ModifierToken<TKind>;
    },
    createStringLiteral(text: string): ast.StringLiteral {
        return ast.factory.createStringLiteral(text, ast.TokenFlags.None);
    },
    createNumericLiteral(text: string | number): ast.NumericLiteral {
        return ast.factory.createNumericLiteral(String(text), ast.TokenFlags.None);
    },
    createPropertyAccessExpression(
        expression: ast.Expression,
        name: string | ast.MemberName
    ): ast.PropertyAccessExpression {
        return ast.factory.createPropertyAccessExpression(
            expression,
            undefined,
            typeof name === "string" ? ast.factory.createIdentifier(name) : name,
            ast.NodeFlags.None
        );
    },
    createElementAccessExpression(
        expression: ast.Expression,
        index: number | ast.Expression
    ): ast.ElementAccessExpression {
        return ast.factory.createElementAccessExpression(
            expression,
            undefined,
            typeof index === "number" ? ast.factory.createNumericLiteral(String(index), ast.TokenFlags.None) : index,
            ast.NodeFlags.None
        );
    },
    createCallExpression(
        expression: ast.Expression,
        typeArguments: readonly ast.TypeNode[] | undefined,
        argumentsArray: readonly ast.Expression[] | undefined
    ): ast.CallExpression {
        return ast.factory.createCallExpression(
            expression,
            undefined,
            typeArguments,
            argumentsArray ?? [],
            ast.NodeFlags.None
        );
    },
    updateCallExpression(
        node: ast.CallExpression,
        expression: ast.Expression,
        typeArguments: readonly ast.TypeNode[] | undefined,
        argumentsArray: readonly ast.Expression[]
    ): ast.CallExpression {
        return ast.factory.updateCallExpression(node, expression, node.questionDotToken, typeArguments, argumentsArray);
    },
    createPropertyAssignment(name: string | ast.PropertyName, initializer: ast.Expression): ast.PropertyAssignment {
        return ast.factory.createPropertyAssignment(
            undefined,
            typeof name === "string" ? ast.factory.createIdentifier(name) : name,
            undefined,
            undefined,
            initializer
        );
    },
    createConstructorDeclaration(
        modifiers: readonly ast.ModifierLike[] | undefined,
        parameters: readonly ast.ParameterDeclaration[],
        body: ast.Block | undefined
    ): ast.ConstructorDeclaration {
        return ast.factory.createConstructorDeclaration(modifiers, undefined, parameters, undefined, body);
    },
    updateSourceFile(node: ast.SourceFile, statements: readonly ast.Statement[]): ast.SourceFile {
        return ast.factory.updateSourceFile(node, statements, node.endOfFileToken);
    },
};

export function parseCommandLine(commandLine: readonly string[]): sync.ParsedCommandLine {
    const parsed = api.getSharedApi().parseCommandLine(commandLine);
    const cwdPrefix = process.cwd().replace(/\\/g, "/") + "/";
    const options: Record<string, unknown> = { ...parsed.options };
    if (typeof options.project === "string") {
        const normProj = options.project.replace(/\\/g, "/");
        if (normProj.startsWith(cwdPrefix)) {
            const rel = normProj.slice(cwdPrefix.length);
            if (commandLine.includes(rel)) options.project = rel;
        }
    }
    return {
        ...parsed,
        options,
        fileNames: parsed.fileNames.map(f => {
            const norm = f.replace(/\\/g, "/");
            if (norm.startsWith(cwdPrefix)) {
                const rel = norm.slice(cwdPrefix.length);
                if (commandLine.includes(rel)) return rel as sync.RootedFilePath;
            }
            return f as sync.RootedFilePath;
        }),
    };
}

export function parseJsonConfigFileContent(
    json: any,
    _host: any,
    basePath: string,
    existingOptions?: any,
    configFileName?: string
): sync.ParsedCommandLine {
    const resolvedConfigName = configFileName
        ? path.resolve(basePath, configFileName)
        : path.resolve(basePath || process.cwd(), "tsconfig.json");
    const parsed = api.getSharedApi().parseJsonConfigFileContent(json, {
        configFileName: resolvedConfigName as sync.RootedFilePath,
    });
    const mergedOptions: Record<string, unknown> = existingOptions
        ? { ...parsed.options, ...existingOptions }
        : { ...parsed.options };
    if (configFileName === undefined) delete mergedOptions.configFilePath;
    return {
        ...parsed,
        options: mergedOptions,
        raw: json,
    };
}

export function parseConfigFileTextToJson(fileName: string, jsonText: string) {
    return api.getSharedApi().parseConfigFileTextToJson(fileName, jsonText);
}

export function forEachChild<T>(
    node: ast.Node,
    cbNode: (node: ast.Node) => T,
    cbNodes?: (nodes: ast.NodeArray<ast.Node>) => T
): T | undefined {
    return node.forEachChild(cbNode, cbNodes);
}

export function getLineAndCharacterOfPosition(sourceFile: ast.SourceFile, position: number): ast.LineAndCharacter {
    const sf = (ast.getOriginalNode(sourceFile) ?? sourceFile) as ast.SourceFile;
    return sf.getLineAndCharacterOfPosition(position);
}

export function getPositionOfLineAndCharacter(sourceFile: ast.SourceFile, line: number, character: number): number {
    const sf = (ast.getOriginalNode(sourceFile) ?? sourceFile) as ast.SourceFile;
    return sf.getPositionOfLineAndCharacter(line, character);
}

export type AssignmentExpression<TOperator extends ast.Token<ast.BinaryOperator> = ast.Token<ast.BinaryOperator>> =
    ast.BinaryExpression & {
        readonly operatorToken: TOperator;
    };
export type AssignmentPattern = ast.ObjectLiteralExpression | ast.ArrayLiteralExpression;
export type ClassLikeDeclarationBase = ast.ClassLikeDeclaration;
export type FunctionLikeDeclarationBase = ast.FunctionLikeDeclaration;
export type HasModifiers = ast.CanHaveModifiers;
export type MapLike<T> = Record<string, T>;
export type DiagnosticReporter = (diagnostic: sync.Diagnostic) => void;
export type WatchStatusReporter = (
    diagnostic: sync.Diagnostic,
    newLine: string,
    options: sync.CompilerOptions,
    errorCount?: number
) => void;

export function getParseTreeNode<T extends ast.Node>(
    node: T | undefined,
    nodeTest?: (node: ast.Node) => boolean
): T | undefined {
    if (!node) return undefined;
    const orig = ast.getOriginalNode(node);
    if (!nodeTest || nodeTest(orig)) return orig as T;
    return undefined;
}

export interface TransformationContext {
    readonly factory: typeof ast.factory;
    getCompilerOptions(): sync.CompilerOptions;
    startLexicalEnvironment(): void;
    suspendLexicalEnvironment(): void;
    resumeLexicalEnvironment(): void;
    endLexicalEnvironment(): ast.Statement[] | undefined;
    hoistFunctionDeclaration(node: ast.FunctionDeclaration): void;
    hoistVariableDeclaration(node: ast.Identifier): void;
    requestEmitHelper(helper: unknown): void;
    readEmitHelpers(): unknown[] | undefined;
    enableEmitNotification(kind: ast.SyntaxKind): void;
    isEmitNotificationEnabled(kind: ast.SyntaxKind): boolean;
    enableSubstitution(kind: ast.SyntaxKind): void;
    isSubstitutionEnabled(kind: ast.SyntaxKind): boolean;
    onSubstituteNode(hint: number, node: ast.Node): ast.Node;
    onEmitNode(hint: number, node: ast.Node, emitCallback: (hint: number, node: ast.Node) => void): void;
}
export type Transformer<T extends ast.Node> = (node: T) => T;
export type TransformerFactory<T extends ast.Node> = (context: TransformationContext) => Transformer<T>;
export interface CustomTransformer {
    transformSourceFile(node: ast.SourceFile): ast.SourceFile;
}
export type CustomTransformerFactory = (context: TransformationContext) => CustomTransformer;
export interface CustomTransformers {
    before?: (TransformerFactory<ast.SourceFile> | CustomTransformerFactory)[];
    after?: (TransformerFactory<ast.SourceFile> | CustomTransformerFactory)[];
    afterDeclarations?: (TransformerFactory<ast.SourceFile> | CustomTransformerFactory)[];
}
