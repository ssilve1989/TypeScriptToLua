import * as ts from "../../ts";
import { TransformationContext } from "../context";
import { LuaLibFeature, importLuaLibFeature } from "../utils/lualib";

export function transformUsingStatements(context: TransformationContext, sourceFile: ts.SourceFile): ts.SourceFile {
    function visit(node: ts.Node): ts.Node {
        if (ts.isBlock(node) || ts.isSourceFile(node)) {
            const [hasUsings, newStatements] = transformBlockWithUsing(context, node.statements, node);
            if (hasUsings) {
                const updatedBlock = ts.isBlock(node)
                    ? ts.factory.updateBlock(node, newStatements)
                    : ts.factory.updateSourceFile(node, newStatements);
                const result = ts.visitEachChild(updatedBlock, visit);
                ts.linkSyntheticParents(result, node.parent);
                return result;
            }
        }
        return ts.visitEachChild(node, visit);
    }
    const transformedSourceFile = ts.visitEachChild(sourceFile, visit);
    return visit(transformedSourceFile) as ts.SourceFile;
}

function isUsingDeclarationList(node: ts.Node): node is ts.VariableStatement {
    return ts.isVariableStatement(node) && (node.declarationList.flags & ts.NodeFlags.Using) !== 0;
}

function transformBlockWithUsing(
    context: TransformationContext,
    statements: ts.NodeArray<ts.Statement> | ts.Statement[],
    block: ts.Block | ts.SourceFile
): [true, ts.Statement[]] | [false] {
    const newStatements: ts.Statement[] = [];

    for (let i = 0; i < statements.length; i++) {
        const statement = statements[i];
        if (isUsingDeclarationList(statement)) {
            const isAwaitUsing = (statement.declarationList.flags & ts.NodeFlags.AwaitContext) !== 0;

            if (isAwaitUsing) {
                importLuaLibFeature(context, LuaLibFeature.UsingAsync);
            } else {
                importLuaLibFeature(context, LuaLibFeature.Using);
            }

            const variableNames = statement.declarationList.declarations.map(d =>
                ts.factory.createParameterDeclaration(undefined, undefined, d.name)
            );
            variableNames.unshift(createThisVoidParameter());

            const followingStatements = statements.slice(i + 1);
            const [followingHasUsings, replacedFollowingStatements] = transformBlockWithUsing(
                context,
                followingStatements,
                block
            );
            const callbackBody = ts.factory.createBlock(
                followingHasUsings ? replacedFollowingStatements : followingStatements
            );

            const callback = ts.factory.createFunctionExpression(
                isAwaitUsing ? [ts.factory.createModifier(ts.SyntaxKind.AsyncKeyword)] : undefined,
                undefined,
                undefined,
                undefined,
                variableNames,
                ts.factory.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword),
                callbackBody
            );

            const functionIdentifier = ts.factory.createIdentifier(isAwaitUsing ? "__TS__UsingAsync" : "__TS__Using");
            let call: ts.Expression = ts.factory.createCallExpression(
                functionIdentifier,
                [],
                [
                    callback,
                    ...statement.declarationList.declarations.map(
                        d => d.initializer ?? ts.factory.createIdentifier("unidentified")
                    ),
                ]
            );

            if (isAwaitUsing) {
                call = ts.factory.createAwaitExpression(call);
            }

            if (ts.isSourceFile(block)) {
                newStatements.push(ts.factory.createExpressionStatement(call));
            } else if (
                block.parent &&
                ts.isBlock(block.parent) &&
                block.parent.statements[block.parent.statements.length - 1] !== block
            ) {
                newStatements.push(ts.factory.createExpressionStatement(call));
            } else {
                newStatements.push(ts.factory.createReturnStatement(call));
            }

            return [true, newStatements];
        } else {
            newStatements.push(statement);
        }
    }
    return [false];
}

function createThisVoidParameter() {
    const voidType = ts.factory.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword);
    return ts.factory.createParameterDeclaration(
        undefined,
        undefined,
        ts.factory.createIdentifier("this"),
        undefined,
        voidType
    );
}
