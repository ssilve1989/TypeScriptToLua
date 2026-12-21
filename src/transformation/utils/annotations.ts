import * as ts from "../../ts";

export enum AnnotationKind {
    CustomConstructor = "customConstructor",
    CompileMembersOnly = "compileMembersOnly",
    NoResolution = "noResolution",
    NoSelf = "noSelf",
    CustomName = "customName",
    NoSelfInFile = "noSelfInFile",
}

const annotationValues = new Map(Object.values(AnnotationKind).map(k => [k.toLowerCase(), k]));

export interface Annotation {
    kind: AnnotationKind;
    args: string[];
}

export type AnnotationsMap = Map<AnnotationKind, Annotation>;

function collectAnnotations(source: ts.Symbol, annotationsMap: AnnotationsMap): void {
    for (const decl of ts.getSymbolDeclarations(source)) {
        for (const [k, v] of getNodeAnnotations(decl)) {
            annotationsMap.set(k, v);
        }
        if (
            ts.isVariableDeclaration(decl) &&
            decl.parent &&
            ts.isVariableDeclarationList(decl.parent) &&
            decl.parent.parent &&
            ts.isVariableStatement(decl.parent.parent)
        ) {
            for (const [k, v] of getNodeAnnotations(decl.parent.parent)) {
                annotationsMap.set(k, v);
            }
        }
    }
}

const symbolAnnotations = new WeakMap<ts.Symbol, AnnotationsMap>();

export function getSymbolAnnotations(symbol: ts.Symbol): AnnotationsMap {
    const known = symbolAnnotations.get(symbol);
    if (known) return known;

    const annotationsMap: AnnotationsMap = new Map();
    collectAnnotations(symbol, annotationsMap);

    symbolAnnotations.set(symbol, annotationsMap);
    return annotationsMap;
}

export function getTypeAnnotations(type: ts.Type): AnnotationsMap {
    // types are not frequently repeatedly polled for annotations, so it's not worth caching them
    const annotationsMap: AnnotationsMap = new Map();
    const sym = type.getSymbol();
    if (sym) {
        getSymbolAnnotations(sym).forEach((value, key) => {
            annotationsMap.set(key, value);
        });
    }
    const aliasSym = type.getAliasSymbol();
    if (aliasSym) {
        getSymbolAnnotations(aliasSym).forEach((value, key) => {
            annotationsMap.set(key, value);
        });
    }
    return annotationsMap;
}

const nodeAnnotations = new WeakMap<ts.Node, AnnotationsMap>();
export function getNodeAnnotations(node: ts.Node): AnnotationsMap {
    const known = nodeAnnotations.get(node);
    if (known) return known;

    const annotationsMap: AnnotationsMap = new Map();
    collectAnnotationsFromTags(annotationsMap, ts.getAllJSDocTags(node, ts.isJSDocUnknownTag));

    nodeAnnotations.set(node, annotationsMap);
    return annotationsMap;
}

function collectAnnotationsFromTags(annotationsMap: AnnotationsMap, tags: readonly ts.JSDocTag[]) {
    for (const tag of tags) {
        const tagName = annotationValues.get(tag.tagName.text.toLowerCase());
        if (!tagName) continue;
        annotationsMap.set(tagName, { kind: tagName, args: getTagArgsFromComment(tag) });
    }
}

const fileAnnotations = new WeakMap<ts.SourceFile, AnnotationsMap>();
export function getFileAnnotations(sourceFile: ts.SourceFile): AnnotationsMap {
    const known = fileAnnotations.get(sourceFile);
    if (known) return known;

    const annotationsMap: AnnotationsMap = new Map();

    if (sourceFile.statements.length > 0) {
        // Manually collect jsDoc because `getJSDocTags` includes tags only from closest comment
        const jsDoc = sourceFile.statements[0].jsDoc;
        if (jsDoc) {
            for (const jsDocElement of jsDoc) {
                if (jsDocElement.tags) {
                    collectAnnotationsFromTags(annotationsMap, jsDocElement.tags);
                }
            }
        }
    }

    fileAnnotations.set(sourceFile, annotationsMap);
    return annotationsMap;
}

function getTagArgsFromComment(tag: ts.JSDocTag): string[] {
    if (tag.comment) {
        const comment: string | readonly { text: string }[] = tag.comment as any;
        const fullText = typeof comment === "string" ? comment : comment.map(part => part.text).join("");
        const firstLine = fullText.split("\n")[0];
        return firstLine.trim().split(" ");
    }

    return [];
}
