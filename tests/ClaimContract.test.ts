import { describe, it, expect, beforeEach } from "vitest";
import { stringAsciiCV, uintCV } from "@stacks/transactions";

const ERR_INVALID_CLAIM_TYPE = 102;
const ERR_INVALID_AMOUNT = 103;
const ERR_CLAIM_ALREADY_EXISTS = 104;
const ERR_OUTAGE_NOT_FOUND = 109;
const ERR_INVALID_VERIFIER = 110;
const ERR_INVALID_STATUS = 106;

interface Claim {
  user: string;
  outageId: number;
  type: string;
  amount: number;
  status: string;
  timestamp: number;
  verifier: string | null;
}

interface Outage {
  startTime: number;
  endTime: number;
  provider: string;
  description: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class ClaimContractMock {
  state: {
    nextClaimId: number;
    admin: string;
    oracle: string;
    feeAmount: number;
    maxClaimsPerOutage: number;
    claims: Map<number, Claim>;
    claimsByUser: Map<string, number>;
  } = {
    nextClaimId: 1,
    admin: "ST1ADMIN",
    oracle: "ST1ORACLE",
    feeAmount: 500,
    maxClaimsPerOutage: 1000,
    claims: new Map(),
    claimsByUser: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1USER";
  stxTransfers: Array<{ amount: number; from: string; to: string }> = [];
  outageRegistry: Map<number, Outage> = new Map();

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextClaimId: 1,
      admin: "ST1ADMIN",
      oracle: "ST1ORACLE",
      feeAmount: 500,
      maxClaimsPerOutage: 1000,
      claims: new Map(),
      claimsByUser: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1USER";
    this.stxTransfers = [];
    this.outageRegistry = new Map();
  }

  getClaim(claimId: number): Result<Claim | null> {
    return { ok: true, value: this.state.claims.get(claimId) || null };
  }

  getClaimByUser(user: string, outageId: number): Result<number | null> {
    const key = `${user}:${outageId}`;
    return { ok: true, value: this.state.claimsByUser.get(key) || null };
  }

  getFeeAmount(): Result<number> {
    return { ok: true, value: this.state.feeAmount };
  }

  getMaxClaimsPerOutage(): Result<number> {
    return { ok: true, value: this.state.maxClaimsPerOutage };
  }

  setFeeAmount(newFee: number): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: false };
    if (newFee < 0) return { ok: false, value: false };
    this.state.feeAmount = newFee;
    return { ok: true, value: true };
  }

  setOracle(newOracle: string): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: false };
    this.state.oracle = newOracle;
    return { ok: true, value: true };
  }

  setMaxClaimsPerOutage(newMax: number): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: false };
    if (newMax <= 0) return { ok: false, value: false };
    this.state.maxClaimsPerOutage = newMax;
    return { ok: true, value: true };
  }

  submitClaim(outageId: number, claimType: string, amount: number): Result<number> {
    if (!["virtual", "in-person"].includes(claimType)) return { ok: false, value: ERR_INVALID_CLAIM_TYPE };
    if (amount < 100 || amount > 1000000) return { ok: false, value: ERR_INVALID_AMOUNT };
    if (!this.outageRegistry.has(outageId)) return { ok: false, value: ERR_OUTAGE_NOT_FOUND };
    const user = this.caller;
    const key = `${user}:${outageId}`;
    if (this.state.claimsByUser.has(key)) return { ok: false, value: ERR_CLAIM_ALREADY_EXISTS };
    const claimsForOutage = Array.from(this.state.claims.values()).filter(c => c.outageId === outageId).length;
    if (claimsForOutage >= this.state.maxClaimsPerOutage) return { ok: false, value: ERR_INVALID_AMOUNT };
    this.stxTransfers.push({ amount: this.state.feeAmount, from: user, to: this.state.admin });
    const claimId = this.state.nextClaimId;
    const claim: Claim = {
      user,
      outageId,
      type: claimType,
      amount,
      status: "pending",
      timestamp: this.blockHeight,
      verifier: null,
    };
    this.state.claims.set(claimId, claim);
    this.state.claimsByUser.set(key, claimId);
    this.state.nextClaimId++;
    return { ok: true, value: claimId };
  }

  updateClaimStatus(claimId: number, newStatus: string, verifier: string): Result<boolean> {
    const claim = this.state.claims.get(claimId);
    if (!claim) return { ok: false, value: false };
    const isOracle = this.caller === this.state.oracle;
    const isTechnician = claim.type === "in-person" && this.caller === verifier;
    if (!(isOracle && claim.type === "virtual") && !isTechnician) return { ok: false, value: ERR_INVALID_VERIFIER };
    if (!["verified", "rejected"].includes(newStatus)) return { ok: false, value: ERR_INVALID_STATUS };
    this.state.claims.set(claimId, { ...claim, status: newStatus, verifier, timestamp: this.blockHeight });
    return { ok: true, value: true };
  }

  addOutage(outageId: number, outage: Outage) {
    this.outageRegistry.set(outageId, outage);
  }
}

describe("ClaimContract", () => {
  let contract: ClaimContractMock;

  beforeEach(() => {
    contract = new ClaimContractMock();
    contract.reset();
    contract.addOutage(1, { startTime: 100, endTime: 200, provider: "ST1PROVIDER", description: "Test outage" });
  });

  it("submits a virtual claim successfully", () => {
    const result = contract.submitClaim(1, "virtual", 5000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(1);
    const claim = contract.getClaim(1).value;
    expect(claim).toEqual({
      user: "ST1USER",
      outageId: 1,
      type: "virtual",
      amount: 5000,
      status: "pending",
      timestamp: 0,
      verifier: null,
    });
    expect(contract.stxTransfers).toEqual([{ amount: 500, from: "ST1USER", to: "ST1ADMIN" }]);
    const userClaim = contract.getClaimByUser("ST1USER", 1).value;
    expect(userClaim).toBe(1);
  });

  it("rejects claim with invalid type", () => {
    const result = contract.submitClaim(1, "invalid", 5000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_CLAIM_TYPE);
  });

  it("rejects claim with invalid amount", () => {
    const result = contract.submitClaim(1, "virtual", 50);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_AMOUNT);
  });

  it("rejects claim for non-existent outage", () => {
    const result = contract.submitClaim(999, "virtual", 5000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_OUTAGE_NOT_FOUND);
  });

  it("rejects duplicate claim for same user and outage", () => {
    contract.submitClaim(1, "virtual", 5000);
    const result = contract.submitClaim(1, "virtual", 5000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_CLAIM_ALREADY_EXISTS);
  });

  it("updates virtual claim status by oracle", () => {
    contract.submitClaim(1, "virtual", 5000);
    contract.caller = "ST1ORACLE";
    const result = contract.updateClaimStatus(1, "verified", "ST1ORACLE");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const claim = contract.getClaim(1).value;
    expect(claim?.status).toBe("verified");
    expect(claim?.verifier).toBe("ST1ORACLE");
    expect(claim?.timestamp).toBe(0);
  });

  it("updates in-person claim status by technician", () => {
    contract.submitClaim(1, "in-person", 5000);
    contract.caller = "ST1TECH";
    const result = contract.updateClaimStatus(1, "rejected", "ST1TECH");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const claim = contract.getClaim(1).value;
    expect(claim?.status).toBe("rejected");
    expect(claim?.verifier).toBe("ST1TECH");
  });

  it("rejects status update by unauthorized caller", () => {
    contract.submitClaim(1, "virtual", 5000);
    contract.caller = "ST2FAKE";
    const result = contract.updateClaimStatus(1, "verified", "ST2FAKE");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_VERIFIER);
  });

  it("rejects invalid status update", () => {
    contract.submitClaim(1, "virtual", 5000);
    contract.caller = "ST1ORACLE";
    const result = contract.updateClaimStatus(1, "invalid", "ST1ORACLE");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STATUS);
  });

  it("rejects status update for non-existent claim", () => {
    contract.caller = "ST1ORACLE";
    const result = contract.updateClaimStatus(999, "verified", "ST1ORACLE");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets fee amount successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setFeeAmount(1000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.feeAmount).toBe(1000);
    contract.caller = "ST1USER";
    contract.submitClaim(1, "virtual", 5000);
    expect(contract.stxTransfers).toEqual([{ amount: 1000, from: "ST1USER", to: "ST1ADMIN" }]);
  });

  it("rejects set fee amount by non-admin", () => {
    contract.caller = "ST2FAKE";
    const result = contract.setFeeAmount(1000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets oracle successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setOracle("ST2ORACLE");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.oracle).toBe("ST2ORACLE");
  });

  it("sets max claims per outage successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setMaxClaimsPerOutage(500);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.maxClaimsPerOutage).toBe(500);
  });

  it("parses claim parameters with Clarity types", () => {
    const claimType = stringAsciiCV("virtual");
    const amount = uintCV(5000);
    const outageId = uintCV(1);
    expect(claimType.value).toBe("virtual");
    expect(amount.value).toEqual(BigInt(5000));
    expect(outageId.value).toEqual(BigInt(1));
  });
});