function decodeJsxEntities(text: string): string {
    return text.replace(/&(?:#x([0-9a-fA-F]+)|#([0-9]+)|([a-zA-Z]+));/g, (match, hex, dec, named) => {
        if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
        if (dec) return String.fromCodePoint(Number.parseInt(dec, 10));
        switch (named) {
            case "lt":
                return "<";
            case "gt":
                return ">";
            case "amp":
                return "&";
            case "quot":
                return '"';
            case "apos":
                return "'";
            case "nbsp":
                return "\u00A0";
            default:
                return match;
        }
    });
}

import * as ts from "../../ts";
import { CompilerOptions } from "../../CompilerOptions";

function setSyntheticParents(node: ts.Node, parent: ts.Node | undefined): void {
    if (!ts.isRemoteNode(node)) {
        (node as { parent: ts.Node | undefined }).parent = parent;
    }
    node.forEachChild(child => {
        if (!ts.isRemoteNode(child)) {
            setSyntheticParents(child, node);
        }
    });
}

function createEntityExpression(name: string): ts.Expression {
    const parts = name.split(".");
    let expr: ts.Expression = ts.factory.createIdentifier(parts[0]);
    for (let i = 1; i < parts.length; i++) {
        expr = ts.factory.createPropertyAccessExpression(expr, ts.factory.createIdentifier(parts[i]));
    }
    return expr;
}

function transformTagName(tagName: ts.JsxTagNameExpression): ts.Expression {
    if (ts.isIdentifier(tagName)) {
        const text = tagName.text;
        if (/^[a-z]/.test(text) || text.includes("-")) {
            return ts.factory.createStringLiteral(text);
        }
        return tagName;
    }
    return tagName;
}

function transformJsxAttributes(attributes: ts.JsxAttributes, visit: (node: ts.Node) => ts.Node): ts.Expression {
    if (attributes.properties.length === 0) {
        return ts.factory.createNull();
    }
    const props: ts.ObjectLiteralElementLike[] = [];
    for (const attr of attributes.properties) {
        if (ts.isJsxSpreadAttribute(attr)) {
            props.push(ts.factory.createSpreadAssignment(visit(attr.expression) as ts.Expression));
        } else if (ts.isJsxAttribute(attr)) {
            const nameText = ts.isIdentifier(attr.name) ? attr.name.text : attr.name.getText();
            const propName: ts.PropertyName = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(nameText)
                ? ts.factory.createIdentifier(nameText)
                : ts.factory.createStringLiteral(nameText);
            let value: ts.Expression;
            if (!attr.initializer) {
                value = ts.factory.createKeywordExpression(ts.SyntaxKind.TrueKeyword);
            } else if (ts.isStringLiteral(attr.initializer)) {
                value = ts.factory.createStringLiteral(decodeJsxEntities(attr.initializer.text));
            } else if (ts.isJsxExpression(attr.initializer)) {
                value = attr.initializer.expression
                    ? (visit(attr.initializer.expression) as ts.Expression)
                    : ts.factory.createKeywordExpression(ts.SyntaxKind.TrueKeyword);
            } else {
                value = visit(attr.initializer) as ts.Expression;
            }
            props.push(ts.factory.createPropertyAssignment(propName, value));
        }
    }
    return ts.factory.createObjectLiteralExpression(props);
}

function trimJsxText(text: string): string | undefined {
    const lines = text.split(/\r\n|\n|\r/);
    let lastNonEmpty = 0;
    for (let i = 0; i < lines.length; i++) {
        if (/[^ \t]/.test(lines[i])) lastNonEmpty = i;
    }
    let result = "";
    for (let i = 0; i < lines.length; i++) {
        const isFirst = i === 0;
        const isLast = i === lines.length - 1;
        let line = lines[i].replace(/\t/g, " ");
        if (!isFirst) line = line.replace(/^[ ]+/, "");
        if (!isLast) line = line.replace(/[ ]+$/, "");
        if (line.length > 0) {
            if (result.length > 0) result += " ";
            result += line;
        } else if (i === lastNonEmpty && result.length > 0 && !isLast) {
            // ignore trailing blank lines
        }
    }
    return result.length > 0 ? result : undefined;
}

function transformJsxChildren(children: readonly ts.JsxChild[], visit: (node: ts.Node) => ts.Node): ts.Expression[] {
    const result: ts.Expression[] = [];
    for (const child of children) {
        if (ts.isJsxText(child)) {
            if (child.containsOnlyTriviaWhiteSpaces) continue;
            const trimmed = trimJsxText(child.text);
            if (trimmed !== undefined) {
                result.push(ts.factory.createStringLiteral(decodeJsxEntities(trimmed)));
            }
        } else if (ts.isJsxExpression(child)) {
            if (child.expression) {
                const visited = visit(child.expression) as ts.Expression;
                result.push(child.dotDotDotToken ? ts.factory.createSpreadElement(visited) : visited);
            }
        } else {
            result.push(visit(child) as ts.Expression);
        }
    }
    return result;
}

export function transformJsxSourceFile(sourceFile: ts.SourceFile, options: CompilerOptions): ts.SourceFile {
    const jsxPragma = sourceFile.text.match(/@jsx\s+([A-Za-z_$][\w$.]*)/);
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty jsxFactory uses the default
    const factoryName = jsxPragma ? jsxPragma[1] : options.jsxFactory || "React.createElement";
    const fragPragma = sourceFile.text.match(/@jsxFrag\s+([A-Za-z_$][\w$.]*)/);
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty jsxFragmentFactory uses the default
    const fragmentName = fragPragma ? fragPragma[1] : options.jsxFragmentFactory || "React.Fragment";

    function visit(node: ts.Node): ts.Node {
        if (ts.isJsxElement(node)) {
            const tag = transformTagName(node.openingElement.tagName);
            const props = transformJsxAttributes(node.openingElement.attributes, visit);
            const children = transformJsxChildren(node.children, visit);
            const call = ts.factory.createCallExpression(createEntityExpression(factoryName), undefined, [
                tag,
                props,
                ...children,
            ]);
            ts.setOriginalNode(call, node);
            setSyntheticParents(call, node.parent);
            return call;
        }
        if (ts.isJsxSelfClosingElement(node)) {
            const tag = transformTagName(node.tagName);
            const props = transformJsxAttributes(node.attributes, visit);
            const call = ts.factory.createCallExpression(createEntityExpression(factoryName), undefined, [tag, props]);
            ts.setOriginalNode(call, node);
            setSyntheticParents(call, node.parent);
            return call;
        }
        if (ts.isJsxFragment(node)) {
            const children = transformJsxChildren(node.children, visit);
            const call = ts.factory.createCallExpression(createEntityExpression(factoryName), undefined, [
                createEntityExpression(fragmentName),
                ts.factory.createNull(),
                ...children,
            ]);
            ts.setOriginalNode(call, node);
            setSyntheticParents(call, node.parent);
            return call;
        }
        return ts.visitEachChild(node, visit);
    }

    return ts.visitEachChild(sourceFile, visit);
}
