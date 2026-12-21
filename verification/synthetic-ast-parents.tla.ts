// Formal model of synthetic AST parent linking and findFirstNodeAbove traversal
// in src/transformation/pre-transformers/using-transformer.ts and src/transformation/utils/typescript/index.ts

type Phase = "initial" | "transformed" | "linked";
type NodeId = "none" | "fn" | "blockRemote" | "blockSynth1" | "blockSynth2" | "awaitNode";

let phase: Phase = "initial";
let activeBlock: "blockRemote" | "blockSynth1" | "blockSynth2" = "blockRemote";
const parentOf: Record<NodeId, NodeId> = {
    none: "none",
    fn: "none",
    blockRemote: "fn",
    blockSynth1: "none",
    blockSynth2: "none",
    awaitNode: "blockRemote",
};
const originalOf: Record<NodeId, NodeId> = {
    none: "none",
    fn: "fn",
    blockRemote: "blockRemote",
    blockSynth1: "blockRemote",
    blockSynth2: "blockSynth1",
    awaitNode: "awaitNode",
};

export const transformUsing = () => {
    if (phase !== "initial") return;
    activeBlock = "blockSynth1";
    parentOf.blockSynth1 = "none";
    parentOf.awaitNode = "none";
    phase = "transformed";
};

export const visitEachChildWrap = () => {
    if (phase !== "transformed" || activeBlock !== "blockSynth1") return;
    activeBlock = "blockSynth2";
    parentOf.blockSynth2 = "none";
    originalOf.blockSynth2 = "blockSynth1";
};

export const linkSyntheticParents = () => {
    if (phase !== "transformed") return;
    parentOf[activeBlock] = "fn";
    parentOf.awaitNode = activeBlock;
    phase = "linked";
};

// Models findFirstNodeAbove: step via parent ?? original.parent
const resolveParent = (n: NodeId): NodeId => {
    if (parentOf[n] !== "none") return parentOf[n];
    const orig = originalOf[n];
    return parentOf[orig];
};

export const awaitReachesEnclosingFnWhenLinked = () => {
    if (phase !== "linked") return true;
    const p1 = resolveParent("awaitNode");
    if (p1 === "fn") return true;
    if (p1 === "none") return false;
    const p2 = resolveParent(p1);
    return p2 === "fn";
};

export const blockReachesFnWhenLinked = () => {
    if (phase !== "linked") return true;
    return resolveParent(activeBlock) === "fn";
};
