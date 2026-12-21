// Formal model of shared tsgo API and program/snapshot lifecycle in src/ts-api.ts

type ApiState = "idle" | "open" | "closed";
type Slot = "p1" | "p2";
type ProgramSlotState = "none" | "direct" | "snapshot" | "disposed";

let apiState: ApiState = "idle";
let exitHookRegistered = false;
const programs: Record<Slot, ProgramSlotState> = { p1: "none", p2: "none" };
let liveSnapshots = 0;

export const createDirectProgram = (slot: Slot) => {
    if (programs[slot] === "direct" || programs[slot] === "snapshot") return;
    if (apiState !== "open") {
        apiState = "open";
        exitHookRegistered = true;
    }
    programs[slot] = "direct";
};

export const createVirtualProgram = (slot: Slot) => {
    if (programs[slot] === "direct" || programs[slot] === "snapshot") return;
    if (apiState !== "open") {
        apiState = "open";
        exitHookRegistered = true;
    }
    programs[slot] = "snapshot";
    liveSnapshots += 1;
};

export const disposeProgram = (slot: Slot) => {
    if (programs[slot] === "none" || programs[slot] === "disposed") return;
    if (programs[slot] === "snapshot") {
        liveSnapshots -= 1;
    }
    programs[slot] = "disposed";
};

export const closeSharedApi = () => {
    if (apiState !== "open") return;
    apiState = "closed";
    if (programs.p1 === "direct" || programs.p1 === "snapshot") {
        programs.p1 = "disposed";
    }
    if (programs.p2 === "direct" || programs.p2 === "snapshot") {
        programs.p2 = "disposed";
    }
    liveSnapshots = 0;
};

export const apiOpenWhenProgramsActive = () =>
    (programs.p1 !== "direct" &&
        programs.p1 !== "snapshot" &&
        programs.p2 !== "direct" &&
        programs.p2 !== "snapshot") ||
    apiState === "open";

export const snapshotCountMatchesLiveSnapshots = () => {
    const count = (programs.p1 === "snapshot" ? 1 : 0) + (programs.p2 === "snapshot" ? 1 : 0);
    return liveSnapshots === count;
};

export const noNegativeSnapshots = () => liveSnapshots >= 0;

export const exitHookRegisteredOnceOpened = () => apiState === "idle" || exitHookRegistered;

export const noLeakedSnapshotsWhenClosed = () => apiState !== "closed" || liveSnapshots === 0;
