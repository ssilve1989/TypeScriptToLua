import * as assert from "assert";
// dist/ts.js re-exports typescript/ast, which Node cannot expose as named exports.
import type * as TS from "../../../dist/ts.js";
import tsModule from "../../../dist/ts.js";
import * as tstl from "../../../dist/index.js";
import { visitAndReplace } from "./utils.ts";

const ts: typeof TS = tsModule;

export const program = (program: TS.Program, options: { value: any }): TS.TransformerFactory<TS.SourceFile> =>
    checker(program.getTypeChecker(), options);

export const config =
    ({ value }: { value: any }): TS.TransformerFactory<TS.SourceFile> =>
    context =>
    file =>
        visitAndReplace(context, file, node => {
            if (!ts.isReturnStatement(node)) return;
            return ts.factory.updateReturnStatement(node, value ? ts.factory.createTrue() : ts.factory.createFalse());
        });

export const checker =
    (checker: TS.TypeChecker, { value }: { value: any }): TS.TransformerFactory<TS.SourceFile> =>
    context =>
    file =>
        visitAndReplace(context, file, node => {
            if (!ts.isReturnStatement(node) || !node.expression) return;
            const type = checker.getTypeAtLocation(node.expression);
            if ((type.flags & ts.TypeFlags.BooleanLiteral) === 0) return;
            return ts.factory.updateReturnStatement(node, value ? ts.factory.createTrue() : ts.factory.createFalse());
        });

export const raw: TS.TransformerFactory<TS.SourceFile> = context => file =>
    visitAndReplace(context, file, node => {
        if (!ts.isReturnStatement(node)) return;
        return ts.factory.updateReturnStatement(node, ts.factory.createTrue());
    });

export const compilerOptions =
    (options: tstl.CompilerOptions): TS.TransformerFactory<TS.SourceFile> =>
    context =>
    file => {
        assert.ok(options.plugins?.length === 1);
        return visitAndReplace(context, file, node => {
            if (!ts.isReturnStatement(node)) return;
            return ts.factory.updateReturnStatement(node, ts.factory.createTrue());
        });
    };

export const renameFunction: TS.TransformerFactory<TS.SourceFile> = context => file =>
    visitAndReplace(context, file, node => {
        if (!ts.isFunctionDeclaration(node)) return;
        return ts.factory.updateFunctionDeclaration(
            node,
            node.modifiers,
            node.asteriskToken,
            ts.factory.createIdentifier("renamed"),
            node.typeParameters,
            node.parameters,
            node.type,
            node.body
        );
    });
