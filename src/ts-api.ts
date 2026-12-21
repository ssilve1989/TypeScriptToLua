import * as fs from "fs";
import * as path from "path";
import * as ast from "typescript/ast";
import {
    API,
    Checker,
    Diagnostic,
    DiagnosticCategory,
    IndexKind,
    JsxEmit,
    isTypeReference,
    Program,
    RawCompilerOptions,
    Signature,
    Snapshot,
    sortAndDeduplicateDiagnostics,
    Symbol,
    SymbolFlags,
    Type,
} from "typescript/sync";

export enum ExitStatus {
    Success = 0,
    DiagnosticsPresent_OutputsSkipped = 1,
    DiagnosticsPresent_OutputsGenerated = 2,
}

export type WriteFileCallback = (
    fileName: string,
    text: string,
    writeByteOrderMark: boolean,
    onError?: (message: string) => void,
    sourceFiles?: readonly ast.SourceFile[]
) => void;

export interface System {
    args: string[];
    newLine: string;
    useCaseSensitiveFileNames: boolean;
    write(s: string): void;
    writeOutputIsTTY?(): boolean;
    readFile(path: string, encoding?: string): string | undefined;
    writeFile(path: string, data: string, writeByteOrderMark?: boolean): void;
    fileExists(path: string): boolean;
    directoryExists(path: string): boolean;
    getCurrentDirectory(): string;
    exit(exitCode?: number): void;
}

export const sys: System = {
    args: process.argv.slice(2),
    newLine: "\n",
    useCaseSensitiveFileNames: process.platform !== "win32" && process.platform !== "darwin",
    write(s: string) {
        process.stdout.write(s);
    },
    writeOutputIsTTY() {
        return Boolean(process.stdout.isTTY);
    },
    readFile(filePath: string) {
        try {
            return fs.readFileSync(filePath, "utf8");
        } catch {
            return undefined;
        }
    },
    writeFile(filePath: string, data: string, writeByteOrderMark?: boolean) {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, writeByteOrderMark ? "\uFEFF" + data : data, "utf8");
    },
    fileExists(filePath: string) {
        try {
            return fs.statSync(filePath).isFile();
        } catch {
            return false;
        }
    },
    directoryExists(dirPath: string) {
        try {
            return fs.statSync(dirPath).isDirectory();
        } catch {
            return false;
        }
    },
    getCurrentDirectory() {
        return process.cwd();
    },
    exit(exitCode?: number) {
        process.exit(exitCode);
    },
};

export type ApiLifecycleState = "idle" | "open" | "closed";

let apiState: ApiLifecycleState = "idle";
let sharedApi: API | undefined;
let exitHookRegistered = false;
const ownedSnapshots = new WeakMap<Program, Snapshot>();
const programConfigPaths = new WeakMap<Program, string>();
// A mark on the program, not module state, so a second tstl copy (such as one a plugin loads) sees it too.
const virtualProgramMark = "__typescriptToLuaVirtualProgram";

export function markVirtualProgram(program: Program): void {
    (program as any)[virtualProgramMark] = true;
}

export function isVirtualProgram(program: Program): boolean {
    return (program as any)[virtualProgramMark] === true;
}

export function getApiLifecycleState(): ApiLifecycleState {
    return apiState;
}

export function getSharedApi(): API {
    if (!sharedApi) {
        sharedApi = new API({ cwd: process.cwd() });
        apiState = "open";
        if (!exitHookRegistered) {
            exitHookRegistered = true;
            process.once("exit", closeSharedApi);
        }
    }
    return sharedApi;
}

export function closeSharedApi(): void {
    if (sharedApi) {
        const api = sharedApi;
        sharedApi = undefined;
        apiState = "closed";
        try {
            api.close();
        } catch {
            // Already closed
        }
    }
}

export function registerProgramSnapshot(program: Program, snapshot: Snapshot): void {
    ownedSnapshots.set(program, snapshot);
}

export function setProgramConfigPath(program: Program, configFilePath: string): void {
    programConfigPaths.set(program, configFilePath);
}

export function getProgramConfigPath(program: Program): string | undefined {
    return programConfigPaths.get(program);
}

export function disposeProgram(program: Program): void {
    const snapshot = ownedSnapshots.get(program);
    if (snapshot) {
        ownedSnapshots.delete(program);
        try {
            if (!snapshot.isDisposed()) {
                snapshot.dispose();
            }
        } catch {
            // Already disposed
        }
        return;
    }
    try {
        program.dispose();
    } catch {
        // Already disposed
    }
}

export function attachCustomCompilerOptions(program: Program, rawOptions: Record<string, unknown>): void {
    if (!("getSourceFiles" in program)) {
        Object.defineProperty(program, "getSourceFiles", {
            configurable: true,
            value: () => getProgramSourceFiles(program),
        });
    }
    const origGetCompilerOptions = program.getCompilerOptions.bind(program);
    let cached: Record<string, unknown> | undefined;
    Object.defineProperty(program, "getCompilerOptions", {
        configurable: true,
        value() {
            if (!cached) {
                cached = { ...rawOptions, ...origGetCompilerOptions() };
                if (rawOptions.plugins !== undefined) {
                    cached.plugins = rawOptions.plugins;
                }
            }
            return cached;
        },
    });
}

export function createProgram(
    rootNames: readonly string[],
    options: RawCompilerOptions,
    createProgramOptions?: {
        projectReferences?: ReadonlyArray<{ path: string; prepend?: boolean; circular?: boolean }>;
    }
): Program {
    const api = getSharedApi();
    const cleanedOptions: Record<string, unknown> = { ...options };
    const configFilePath =
        typeof cleanedOptions.configFilePath === "string" ? cleanedOptions.configFilePath : undefined;
    const program = api.createProgram(
        rootNames,
        cleanedOptions,
        createProgramOptions?.projectReferences
            ? { projectReferences: createProgramOptions.projectReferences }
            : undefined
    );
    attachCustomCompilerOptions(program, cleanedOptions);
    Object.defineProperty(program, "getCommonSourceDirectory", {
        configurable: true,
        writable: true,
        value: () => computeCommonSourceDirectory(program),
    });
    if (configFilePath) {
        setProgramConfigPath(program, configFilePath);
    }
    return program;
}

export function getPreEmitDiagnostics(program: Program): readonly Diagnostic[] {
    const options = program.getCompilerOptions();
    const diagnostics: Diagnostic[] = [
        ...program.getGlobalDiagnostics(),
        ...program.getProgramDiagnostics(),
        ...program.getSyntacticDiagnostics(),
        ...program.getSemanticDiagnostics(),
    ];
    if (options.declaration || options.composite) {
        diagnostics.push(...program.getDeclarationDiagnostics());
    }
    return sortAndDeduplicateDiagnostics(diagnostics);
}

export function getCommonSourceDirectory(program: Program): string {
    const custom = (program as unknown as { getCommonSourceDirectory?: () => string }).getCommonSourceDirectory;
    if (typeof custom === "function") {
        return custom.call(program);
    }
    return computeCommonSourceDirectory(program);
}

function computeCommonSourceDirectory(program: Program): string {
    const files = program
        .getSourceFileNames()
        .map(name => program.getSourceFile(name))
        .filter(
            (sf): sf is ast.SourceFile =>
                sf !== undefined &&
                !sf.isDeclarationFile &&
                !program.isSourceFileFromExternalLibrary(sf) &&
                !program.isSourceFileDefaultLibrary(sf)
        );
    if (files.length === 0) {
        return program.getCurrentDirectory();
    }
    const dirs = files.map(f => path.dirname(f.fileName).replace(/\\/g, "/").split("/"));
    const common: string[] = [];
    for (let i = 0; i < dirs[0].length; i++) {
        const segment = dirs[0][i];
        if (dirs.every(d => d[i] === segment)) {
            common.push(segment);
        } else {
            break;
        }
    }
    return common.join("/") || "/";
}

export function getDecorators(node: ast.Node): readonly ast.Decorator[] | undefined {
    if (!ast.canHaveDecorators(node)) return undefined;
    const decorators = (node as { modifiers?: ast.NodeArray<ast.ModifierLike> }).modifiers?.filter(ast.isDecorator);
    return decorators && decorators.length > 0 ? decorators : undefined;
}

export function getModifiers(node: ast.Node): readonly ast.Modifier[] | undefined {
    return node.getModifiers();
}

export function getSymbolDeclarations(symbol: Symbol | undefined): ast.Declaration[] {
    if (!symbol) return [];
    const result: ast.Declaration[] = [];
    for (const handle of symbol.declarations) {
        const resolved = handle.resolve();
        if (resolved) result.push(resolved);
    }
    return result;
}

export function getSymbolValueDeclaration(symbol: Symbol | undefined): ast.Declaration | undefined {
    return symbol?.valueDeclaration?.resolve();
}

export function getSignatureDeclaration(signature: Signature | undefined): ast.SignatureDeclaration | undefined {
    return signature?.declaration?.resolve() as ast.SignatureDeclaration | undefined;
}

export function getElementTypeOfArrayType(checker: Checker, type: Type): Type | undefined {
    if (checker.isArrayType(type) && isTypeReference(type)) {
        const args = checker.getTypeArguments(type);
        return args[0];
    }
    return undefined;
}

export function getContextualTypeForObjectLiteralElement(
    checker: Checker,
    element: ast.ObjectLiteralElementLike
): Type | undefined {
    if (!ast.isObjectLiteralExpression(element.parent)) return undefined;
    const objType = checker.getContextualType(element.parent);
    if (!objType || ast.isSpreadAssignment(element) || !element.name) return undefined;
    let propName: string | undefined;
    if (ast.isIdentifier(element.name) || ast.isStringLiteral(element.name) || ast.isNumericLiteral(element.name)) {
        propName = element.name.text;
    } else if (ast.isComputedPropertyName(element.name)) {
        const expr = element.name.expression;
        if (ast.isStringLiteral(expr) || ast.isNumericLiteral(expr)) {
            propName = expr.text;
        }
    }
    if (propName === undefined) return undefined;
    return checker.getTypeOfPropertyOfType(objType, propName) ?? checker.getIndexTypeOfType(objType, IndexKind.String);
}

export function createDiagnostic(init: {
    file?: ast.SourceFile;
    fileName?: string;
    start?: number;
    length?: number;
    category?: DiagnosticCategory;
    code: number;
    source?: string;
    messageText: string;
}): Diagnostic {
    const pos = init.start ?? 0;
    const end = pos + (init.length ?? 0);
    const fileName = init.file?.fileName ?? (init.fileName as ast.RootedFilePath | undefined);
    const diag: Diagnostic = {
        fileName,
        pos,
        end,
        code: init.code,
        category: init.category ?? DiagnosticCategory.Error,
        source: init.source,
        text: init.messageText,
    };
    if (init.file && init.start !== undefined) {
        const text = init.file.text ?? "";
        const getLC = (p: number) => {
            let line = 0;
            let lastNl = -1;
            const limit = Math.min(p, text.length);
            for (let i = 0; i < limit; i++) {
                if (text.charCodeAt(i) === 10) {
                    line++;
                    lastNl = i;
                }
            }
            return { line, character: limit - lastNl - 1 };
        };
        const startPos = getLC(pos);
        const endPos = getLC(end);
        diag.startPosition = { line: startPos.line, character: startPos.character };
        diag.endPosition = { line: endPos.line, character: endPos.character };
    }
    return diag;
}

export function isClassLike(node: ast.Node): node is ast.ClassLikeDeclaration {
    return ast.isClassDeclaration(node) || ast.isClassExpression(node);
}

export function isAccessor(node: ast.Node): node is ast.AccessorDeclaration {
    return ast.isGetAccessorDeclaration(node) || ast.isSetAccessorDeclaration(node);
}

export function isGetAccessor(node: ast.Node): node is ast.GetAccessorDeclaration {
    return ast.isGetAccessorDeclaration(node);
}

export function isSetAccessor(node: ast.Node): node is ast.SetAccessorDeclaration {
    return ast.isSetAccessorDeclaration(node);
}

export function isMethodSignature(node: ast.Node): node is ast.MethodSignatureDeclaration {
    return ast.isMethodSignatureDeclaration(node);
}

export function isPropertySignature(node: ast.Node): node is ast.PropertySignatureDeclaration {
    return ast.isPropertySignatureDeclaration(node);
}

export interface EmitResolver {
    isValueAliasDeclaration(node: ast.Node): boolean;
    isReferencedAliasDeclaration(node: ast.Node, checkChildren?: boolean): boolean;
    isTopLevelValueImportEqualsWithEntityName(node: ast.ImportEqualsDeclaration): boolean;
}

function resolveAliasedSymbol(checker: Checker, symbol: Symbol | undefined): Symbol | undefined {
    if (!symbol) return undefined;
    if ((symbol.flags & SymbolFlags.Alias) !== 0) {
        try {
            const aliased = checker.getAliasedSymbol(symbol);
            if (!aliased || checker.isUnknownSymbol(aliased)) {
                return undefined;
            }
            return aliased;
        } catch {
            return undefined;
        }
    }
    return symbol;
}

function symbolHasValue(checker: Checker, symbol: Symbol | undefined): boolean {
    if (!symbol) return true;
    const resolved = resolveAliasedSymbol(checker, symbol);
    if (!resolved) return true;
    if (resolved.name === "unknown" && (resolved.flags & SymbolFlags.Transient) !== 0) return true;
    if ((resolved.flags & SymbolFlags.Value) !== 0) {
        return true;
    }
    // Check if an ambient/const enum or namespace has value declarations
    if ((resolved.flags & SymbolFlags.ConstEnum) !== 0) {
        return true;
    }
    return false;
}

function collectImportBindings(sourceFile: ast.SourceFile): Map<string, Set<number>> {
    const bindings = new Map<string, Set<number>>();
    const add = (name: ast.Identifier) => {
        let set = bindings.get(name.text);
        if (!set) {
            set = new Set();
            bindings.set(name.text, set);
        }
        set.add(name.pos);
    };
    for (const stmt of sourceFile.statements) {
        if (ast.isImportDeclaration(stmt) && stmt.importClause && !isImportClauseTypeOnly(stmt.importClause)) {
            if (stmt.importClause.name) add(stmt.importClause.name);
            const nb = stmt.importClause.namedBindings;
            if (nb) {
                if (ast.isNamespaceImport(nb)) {
                    add(nb.name);
                } else if (ast.isNamedImports(nb)) {
                    for (const el of nb.elements) {
                        if (!el.isTypeOnly) add(el.name);
                    }
                }
            }
        } else if (ast.isImportEqualsDeclaration(stmt) && !stmt.isTypeOnly) {
            add(stmt.name);
        }
    }
    return bindings;
}

function isTypeOnlyNodeKind(kind: ast.SyntaxKind): boolean {
    return (
        kind === ast.SyntaxKind.InterfaceDeclaration ||
        kind === ast.SyntaxKind.TypeAliasDeclaration ||
        kind === ast.SyntaxKind.TypeParameter ||
        kind === ast.SyntaxKind.JSDoc ||
        (kind >= ast.SyntaxKind.FirstTypeNode && kind <= ast.SyntaxKind.LastTypeNode)
    );
}

function isIdentifierValueReference(node: ast.Identifier): boolean {
    const parent = node.parent;
    if (!parent) return true;
    if (ast.isPropertyAccessExpression(parent) && parent.name === node) return false;
    if (ast.isQualifiedName(parent) && parent.right === node) return false;
    if (ast.isPropertyAssignment(parent) && parent.name === node) return false;
    if (ast.isMethodDeclaration(parent) && parent.name === node) return false;
    if (ast.isPropertyDeclaration(parent) && parent.name === node) return false;
    if (ast.isGetAccessorDeclaration(parent) && parent.name === node) return false;
    if (ast.isSetAccessorDeclaration(parent) && parent.name === node) return false;
    if (ast.isVariableDeclaration(parent) && parent.name === node) return false;
    if (ast.isFunctionDeclaration(parent) && parent.name === node) return false;
    if (ast.isFunctionExpression(parent) && parent.name === node) return false;
    if (ast.isClassDeclaration(parent) && parent.name === node) return false;
    if (ast.isClassExpression(parent) && parent.name === node) return false;
    if (ast.isParameterDeclaration(parent) && parent.name === node) return false;
    if (ast.isBindingElement(parent) && (parent.name === node || parent.propertyName === node)) return false;
    if (ast.isEnumDeclaration(parent) && parent.name === node) return false;
    if (ast.isEnumMember(parent) && parent.name === node) return false;
    if (ast.isModuleDeclaration(parent) && parent.name === node) return false;
    if (ast.isLabeledStatement(parent) && parent.label === node) return false;
    if (ast.isBreakStatement(parent) && parent.label === node) return false;
    if (ast.isContinueStatement(parent) && parent.label === node) return false;
    if (ast.isJsxAttribute(parent) && parent.name === node) return false;
    return true;
}

export function createEmitResolver(program: Program, checker: Checker, sourceFile: ast.SourceFile): EmitResolver {
    const options = program.getCompilerOptions();
    const jsxFactoryRootNames = new Set<string>();
    if (options.jsx === JsxEmit.React) {
        const jsxFactory =
            typeof options.jsxFactory === "string" && options.jsxFactory.length > 0
                ? options.jsxFactory
                : "React.createElement";
        const jsxFrag =
            typeof options.jsxFragmentFactory === "string" && options.jsxFragmentFactory.length > 0
                ? options.jsxFragmentFactory
                : "React.Fragment";
        jsxFactoryRootNames.add(jsxFactory.split(".")[0]);
        jsxFactoryRootNames.add(jsxFrag.split(".")[0]);
        const text = sourceFile.text;
        const jsxPragma = text.match(/@jsx\s+([A-Za-z_$][\w$]*)/);
        if (jsxPragma) jsxFactoryRootNames.add(jsxPragma[1]);
        const fragPragma = text.match(/@jsxFrag\s+([A-Za-z_$][\w$]*)/);
        if (fragPragma) jsxFactoryRootNames.add(fragPragma[1]);
    }
    let referencedSymbolIds: Set<number> | undefined;

    function getReferencedSymbolIds(): Set<number> {
        if (referencedSymbolIds) return referencedSymbolIds;
        referencedSymbolIds = new Set<number>();
        const importBindings = collectImportBindings(sourceFile);
        if (importBindings.size === 0) return referencedSymbolIds;

        const visit = (node: ast.Node): void => {
            if (isTypeOnlyNodeKind(node.kind)) return;
            if (ast.isImportDeclaration(node) || ast.isImportEqualsDeclaration(node)) return;
            if (ast.isExportDeclaration(node)) {
                if (node.isTypeOnly) return;
                if (node.exportClause && ast.isNamedExports(node.exportClause) && !node.moduleSpecifier) {
                    for (const spec of node.exportClause.elements) {
                        if (spec.isTypeOnly) continue;
                        const id = spec.propertyName ?? spec.name;
                        if (ast.isIdentifier(id) && importBindings.has(id.text)) {
                            const sym =
                                checker.getExportSpecifierLocalTargetSymbol(spec) ?? checker.getSymbolAtLocation(id);
                            if (sym) referencedSymbolIds!.add(sym.id);
                        }
                    }
                }
                return;
            }
            if (ast.isAsExpression(node) || ast.isAssertionExpression(node) || ast.isSatisfiesExpression(node)) {
                visit(node.expression);
                return;
            }
            if (ast.isTypeOfExpression(node)) {
                visit(node.expression);
                return;
            }
            if (ast.isHeritageClause(node) && node.token === ast.SyntaxKind.ImplementsKeyword) {
                return;
            }
            if (ast.isIdentifier(node)) {
                if (importBindings.has(node.text) && isIdentifierValueReference(node)) {
                    const sym = checker.getSymbolAtLocation(node);
                    if (sym) referencedSymbolIds!.add(sym.id);
                }
                return;
            }
            node.forEachChild(visit);
        };
        sourceFile.forEachChild(visit);
        return referencedSymbolIds;
    }

    function isValueAliasDeclaration(node: ast.Node): boolean {
        if (ast.isTypeOnlyImportOrExportDeclaration(node)) {
            return false;
        }
        if (ast.isExportAssignment(node)) {
            if (ast.isIdentifier(node.expression)) {
                const sym = checker.getSymbolAtLocation(node.expression);
                return symbolHasValue(checker, sym);
            }
            return true;
        }
        if (ast.isExportDeclaration(node)) {
            if (node.isTypeOnly) return false;
            if (!node.exportClause || ast.isNamespaceExport(node.exportClause)) return true;
            if (ast.isNamedExports(node.exportClause)) {
                return node.exportClause.elements.some(el => isValueAliasDeclaration(el));
            }
            return true;
        }
        if (ast.isExportSpecifier(node)) {
            if (node.isTypeOnly) return false;
            if (options.verbatimModuleSyntax) return true;
            const sym =
                checker.getExportSpecifierLocalTargetSymbol(node) ??
                checker.getSymbolAtLocation(node.propertyName ?? node.name);
            return symbolHasValue(checker, sym);
        }
        if (ast.isImportSpecifier(node)) {
            if (node.isTypeOnly) return false;
            const sym = checker.getSymbolAtLocation(node.name);
            return symbolHasValue(checker, sym);
        }
        if (ast.isImportClause(node)) {
            if (isImportClauseTypeOnly(node) || !node.name) return false;
            const sym = checker.getSymbolAtLocation(node.name);
            return symbolHasValue(checker, sym);
        }
        if (ast.isNamespaceImport(node)) {
            const sym = checker.getSymbolAtLocation(node.name);
            return symbolHasValue(checker, sym);
        }
        if (ast.isImportEqualsDeclaration(node)) {
            if (node.isTypeOnly) return false;
            const sym = checker.getSymbolAtLocation(node.name);
            return symbolHasValue(checker, sym);
        }
        return true;
    }

    function isReferencedAliasDeclaration(node: ast.Node): boolean {
        if (ast.isTypeOnlyImportOrExportDeclaration(node)) {
            return false;
        }
        if (options.verbatimModuleSyntax) {
            return true;
        }
        if (!isValueAliasDeclaration(node)) {
            return false;
        }
        let bindingId: ast.Identifier | undefined;
        if (ast.isImportSpecifier(node)) bindingId = node.name;
        else if (ast.isImportClause(node)) bindingId = node.name;
        else if (ast.isNamespaceImport(node)) bindingId = node.name;
        else if (ast.isImportEqualsDeclaration(node)) bindingId = node.name;
        if (!bindingId) return false;
        if (jsxFactoryRootNames.has(bindingId.text)) return true;

        const sym = checker.getSymbolAtLocation(bindingId);
        if (!sym) return false;
        return getReferencedSymbolIds().has(sym.id);
    }

    function isTopLevelValueImportEqualsWithEntityName(node: ast.ImportEqualsDeclaration): boolean {
        return ast.isEntityName(node.moduleReference) && node.parent === sourceFile && isValueAliasDeclaration(node);
    }

    return {
        isValueAliasDeclaration,
        isReferencedAliasDeclaration,
        isTopLevelValueImportEqualsWithEntityName,
    };
}

export function isImportClauseTypeOnly(clause: ast.ImportClause): boolean {
    return clause.phaseModifier === ast.SyntaxKind.TypeKeyword;
}

export function getProgramSourceFiles(program: Program): readonly ast.SourceFile[] {
    const result: ast.SourceFile[] = [];
    for (const fileName of program.getSourceFileNames()) {
        const sf = program.getSourceFile(fileName);
        if (sf) result.push(sf);
    }
    return result;
}

export enum OuterExpressionKinds {
    Parentheses = 1 << 0,
    TypeAssertions = 1 << 1,
    NonNullAssertions = 1 << 2,
    PartiallyEmittedExpressions = 1 << 3,
    Assertions = TypeAssertions | NonNullAssertions,
    All = Parentheses | Assertions | PartiallyEmittedExpressions,
}

export function isOuterExpression(node: ast.Node, kinds: OuterExpressionKinds = OuterExpressionKinds.All): boolean {
    switch (node.kind) {
        case ast.SyntaxKind.ParenthesizedExpression:
            return (kinds & OuterExpressionKinds.Parentheses) !== 0;
        case ast.SyntaxKind.TypeAssertionExpression:
        case ast.SyntaxKind.AsExpression:
        case ast.SyntaxKind.SatisfiesExpression:
            return (kinds & OuterExpressionKinds.TypeAssertions) !== 0;
        case ast.SyntaxKind.NonNullExpression:
            return (kinds & OuterExpressionKinds.NonNullAssertions) !== 0;
        case ast.SyntaxKind.PartiallyEmittedExpression:
            return (kinds & OuterExpressionKinds.PartiallyEmittedExpressions) !== 0;
        default:
            return false;
    }
}

export function skipOuterExpressions(
    node: ast.Expression,
    kinds: OuterExpressionKinds = OuterExpressionKinds.All
): ast.Expression {
    let current = node;
    while (isOuterExpression(current, kinds)) {
        current = (current as unknown as { expression: ast.Expression }).expression;
    }
    return current;
}

export function displayPartsToString(displayParts: ReadonlyArray<{ text: string }> | string | undefined): string {
    if (!displayParts) return "";
    if (typeof displayParts === "string") return displayParts;
    return displayParts.map(p => p.text).join("");
}

function isAstNode(value: unknown): value is ast.Node {
    return (
        typeof value === "object" && value !== null && "kind" in value && typeof (value as ast.Node).kind === "number"
    );
}

function isRemoteNode(node: ast.Node): boolean {
    const ctorName = (node as { constructor?: { name?: string } }).constructor?.name;
    return typeof ctorName === "string" && ctorName.startsWith("Remote");
}

function resolveRemoteNode(node: ast.Node): ast.Node | undefined {
    if (isRemoteNode(node)) return node;
    const orig = ast.getOriginalNode(node);
    if (orig && orig !== node && isRemoteNode(orig)) return orig;
    return undefined;
}

export function linkSyntheticParents(node: ast.Node, parent?: ast.Node): void {
    if (isRemoteNode(node)) return;
    if (parent !== undefined) {
        try {
            Object.defineProperty(node, "parent", { value: parent, configurable: true, writable: true });
        } catch {
            // ignore non-configurable
        }
    }
    node.forEachChild(child => {
        linkSyntheticParents(child, node);
    });
}

export function wrapChecker(checker: Checker): Checker {
    return new Proxy(checker, {
        get(target, prop) {
            const val = Reflect.get(target, prop, target);
            if (typeof val !== "function") return val;
            return (...args: unknown[]) => {
                let hasSyntheticWithoutRemote = false;
                const mappedArgs = args.map(arg => {
                    if (!isAstNode(arg)) return arg;
                    const remote = resolveRemoteNode(arg);
                    if (remote) {
                        if (prop === "getResolvedSignature" && !ast.isCallLikeExpression(remote)) {
                            hasSyntheticWithoutRemote = true;
                            return arg;
                        }
                        return remote;
                    }
                    hasSyntheticWithoutRemote = true;
                    return arg;
                });
                if (hasSyntheticWithoutRemote) {
                    if (
                        prop === "getTypeAtLocation" ||
                        prop === "getContextualType" ||
                        prop === "getTypeFromTypeNode"
                    ) {
                        return target.getAnyType();
                    }
                    if (
                        prop === "getSymbolAtLocation" ||
                        prop === "getResolvedSignature" ||
                        prop === "getShorthandAssignmentValueSymbol" ||
                        prop === "getExportSpecifierLocalTargetSymbol"
                    ) {
                        return undefined;
                    }
                    if (prop === "getConstantValue") {
                        return undefined;
                    }
                }
                return val.apply(target, mappedArgs);
            };
        },
    });
}
