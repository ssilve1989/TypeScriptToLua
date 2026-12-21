import * as path from "path";
import * as util from "../../util";
import * as ts from "../../../src/ts";

test("ignore language service plugins", () => {
    util.testFunction`
        return false;
    `
        .setOptions({ plugins: [{ name: path.join(__dirname, "types.ts") }] })
        .expectToEqual(false);
});

test("default type", () => {
    util.testFunction`
        return false;
    `
        .setOptions({ plugins: [{ transform: path.join(__dirname, "fixtures.ts"), import: "program", value: true }] })
        .expectToEqual(true);
});

test("transformer resolution error", () => {
    util.testModule``
        .setOptions({ plugins: [{ transform: path.join(__dirname, "error.ts") }] })
        .expectToHaveDiagnostics();
});

// This tests plugin transformers by transforming the `return false` statement to a `return true` statement.
describe("factory types", () => {
    test.each(["program", "config", "checker", "raw", "compilerOptions"] as const)("%s", type => {
        util.testFunction`
            return false;
        `
            .setOptions({
                plugins: [{ transform: path.join(__dirname, "fixtures.ts"), type, import: type, value: true }],
            })
            .expectToEqual(true);
    });
});

// https://github.com/TypeScriptToLua/TypeScriptToLua/issues/1464
test("transformer with switch does not break (#1464)", () => {
    util.testFunction`
        const foo: number = 3;
        switch (foo) {
            case 2: {
                return 10;
            }
            case 3: {
                return false;
            }
        }
    `
        .setOptions({
            plugins: [{ transform: path.join(__dirname, "fixtures.ts"), import: "program", value: true }],
        })
        .expectToEqual(true);
});

const getDeclaration = (builder: util.TestBuilder) =>
    builder.getLuaResult().transpiledFiles.find(f => f.declaration)?.declaration;

test("afterDeclarations transformer from plugins changes declaration output", () => {
    const builder = util.testModule`
        export function foo() {}
    `.setOptions({
        declaration: true,
        plugins: [
            {
                transform: path.join(__dirname, "fixtures.ts"),
                import: "renameFunction",
                type: "raw",
                afterDeclarations: true,
            },
        ],
    });

    builder.expectToHaveNoDiagnostics();
    expect(getDeclaration(builder)).toContain("function renamed()");
    expect(builder.getMainLuaCodeChunk()).toContain("foo");
});

// Fixtures load from dist as native modules, so define in-process transformers here with the src API.
const returnTrue: ts.TransformerFactory<ts.SourceFile> = context => file => {
    const visit = (node: ts.Node): ts.Node =>
        ts.isReturnStatement(node)
            ? ts.factory.updateReturnStatement(node, ts.factory.createTrue())
            : ts.visitEachChild(node, visit, context);
    return ts.visitEachChild(file, visit, context);
};

const renameFunction: ts.TransformerFactory<ts.SourceFile> = context => file =>
    ts.visitEachChild(
        file,
        node =>
            ts.isFunctionDeclaration(node)
                ? ts.factory.updateFunctionDeclaration(
                      node,
                      node.modifiers,
                      node.asteriskToken,
                      ts.factory.createIdentifier("renamed"),
                      node.typeParameters,
                      node.parameters,
                      node.type,
                      node.body
                  )
                : node,
        context
    );

describe("customTransformers", () => {
    test("before", () => {
        util.testFunction`
            return false;
        `
            .setCustomTransformers({ before: [returnTrue] })
            .expectToEqual(true);
    });

    test("after", () => {
        util.testFunction`
            return false;
        `
            .setCustomTransformers({ after: [returnTrue] })
            .expectToEqual(true);
    });

    test("afterDeclarations", () => {
        const builder = util.testModule`
            export function foo() {}
        `
            .setOptions({ declaration: true })
            .setCustomTransformers({ afterDeclarations: [renameFunction] });

        builder.expectToHaveNoDiagnostics();
        expect(getDeclaration(builder)).toContain("function renamed()");
    });
});
