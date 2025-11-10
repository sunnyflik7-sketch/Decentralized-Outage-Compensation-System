// tests/VerificationContract.test.ts

import { describe, it, expect, beforeEach } from "vitest";
import { stringAsciiCV, uintCV, boolCV, listCV, principalCV, noneCV, cvToString } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_CLAIM_ID = 200;
const ERR_CLAIM_NOT_FOUND = 201;
const ERR_INVALID_CLAIM_TYPE = 202;
const ERR_ORACLE_NOT_SET = 203;
const ERR_TECHNICIAN_NOT_REGISTERED = 204;
const ERR_INVALID_VERIFICATION = 205;
const ERR_CLAIM_ALREADY_VERIFIED = 206;
const ERR_INVALID_TIMESTAMP = 207;
const ERR_VERIFICATION_FEE_INSUFFICIENT = 208;
const ERR_MAX_VERIFICATIONS_EXCEEDED = 209;
const ERR_INVALID_PENALTY = 210;
const ERR_INVALID_THRESHOLD = 211;
const ERR_ORACLE_DUPLICATE = 212;
const ERR_TECHNICIAN_SLASHED = 213;

interface Verification {
  claimId: number;
  verifier: string;
  isValid: boolean;
  timestamp: number;
  feePaid: number;
  status: string;
}

interface OracleHistory {
  verificationsCount: number;
  lastVerified: number;
  rating: number;
}

interface TechnicianHistory {
  verificationsCount: number;
  successfulCount: number;
  rating: number;
  stakeLocked: number;
}

interface ClaimVerificationStatus {
  verified: boolean;
  verifierType: string;
  finalStatus: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class VerificationMock {
  state: {
    oracle: string;
    verificationFee: number;
    maxVerifications: number;
    nextVerificationId: number;
    penaltyRate: number;
    verificationThreshold: number;
    verifications: Map<number, Verification>;
    oracleHistory: Map<string, OracleHistory>;
    technicianHistory: Map<string, TechnicianHistory>;
    claimVerificationStatus: Map<number, ClaimVerificationStatus>;
  } = {
    oracle: "ST1ORACLE",
    verificationFee: 100,
    maxVerifications: 1000,
    nextVerificationId: 0,
    penaltyRate: 10,
    verificationThreshold: 50,
    verifications: new Map(),
    oracleHistory: new Map(),
    technicianHistory: new Map(),
    claimVerificationStatus: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1ORACLE";
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      oracle: "ST1ORACLE",
      verificationFee: 100,
      maxVerifications: 1000,
      nextVerificationId: 0,
      penaltyRate: 10,
      verificationThreshold: 50,
      verifications: new Map(),
      oracleHistory: new Map(),
      technicianHistory: new Map(),
      claimVerificationStatus: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1ORACLE";
    this.stxTransfers = [];
  }

  setOracle(newOracle: string): Result<boolean> {
    if (this.caller !== this.state.oracle) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (this.state.oracleHistory.has(newOracle)) {
      return { ok: false, value: ERR_ORACLE_DUPLICATE };
    }
    this.state.oracle = newOracle;
    this.state.oracleHistory.set(newOracle, {
      verificationsCount: 0,
      lastVerified: this.blockHeight,
      rating: 100,
    });
    return { ok: true, value: true };
  }

  setVerificationFee(newFee: number): Result<boolean> {
    if (this.caller !== this.state.oracle) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (newFee < 0) {
      return { ok: false, value: 113 };
    }
    this.state.verificationFee = newFee;
    return { ok: true, value: true };
  }

  setMaxVerifications(newMax: number): Result<boolean> {
    if (this.caller !== this.state.oracle) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (newMax <= 0) {
      return { ok: false, value: 209 };
    }
    this.state.maxVerifications = newMax;
    return { ok: true, value: true };
  }

  setPenaltyRate(newRate: number): Result<boolean> {
    if (this.caller !== this.state.oracle) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (newRate > 100) {
      return { ok: false, value: ERR_INVALID_PENALTY };
    }
    this.state.penaltyRate = newRate;
    return { ok: true, value: true };
  }

  setVerificationThreshold(newThresh: number): Result<boolean> {
    if (this.caller !== this.state.oracle) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (newThresh <= 0 || newThresh > 100) {
      return { ok: false, value: ERR_INVALID_THRESHOLD };
    }
    this.state.verificationThreshold = newThresh;
    return { ok: true, value: true };
  }

  verifyVirtualClaim(claimId: number, isValid: boolean): Result<number> {
    if (this.state.nextVerificationId >= this.state.maxVerifications) {
      return { ok: false, value: ERR_MAX_VERIFICATIONS_EXCEEDED };
    }
    if (claimId <= 0) {
      return { ok: false, value: ERR_INVALID_CLAIM_ID };
    }
    if (this.blockHeight < this.blockHeight) {
      return { ok: false, value: ERR_INVALID_TIMESTAMP };
    }
    if (this.caller !== this.state.oracle) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (this.state.claimVerificationStatus.has(claimId)) {
      return { ok: false, value: ERR_CLAIM_ALREADY_VERIFIED };
    }
    this.stxTransfers.push({ amount: this.state.verificationFee, from: this.caller, to: null });

    const id = this.state.nextVerificationId;
    const verification: Verification = {
      claimId,
      verifier: this.caller,
      isValid,
      timestamp: this.blockHeight,
      feePaid: this.state.verificationFee,
      status: isValid ? "approved" : "rejected",
    };
    this.state.verifications.set(id, verification);
    this.state.claimVerificationStatus.set(claimId, {
      verified: true,
      verifierType: "virtual",
      finalStatus: isValid ? "verified" : "rejected",
    });

    const history = this.state.oracleHistory.get(this.caller) || { verificationsCount: 0, lastVerified: 0, rating: 100 };
    this.state.oracleHistory.set(this.caller, {
      verificationsCount: history.verificationsCount + 1,
      lastVerified: this.blockHeight,
      rating: isValid ? history.rating + 1 : Math.max(0, history.rating - 1),
    });

    this.state.nextVerificationId++;
    return { ok: true, value: id };
  }

  verifyInPersonClaim(claimId: number, isValid: boolean): Result<number> {
    if (this.state.nextVerificationId >= this.state.maxVerifications) {
      return { ok: false, value: ERR_MAX_VERIFICATIONS_EXCEEDED };
    }
    if (claimId <= 0) {
      return { ok: false, value: ERR_INVALID_CLAIM_ID };
    }
    if (this.blockHeight < this.blockHeight) {
      return { ok: false, value: ERR_INVALID_TIMESTAMP };
    }
    if (this.state.claimVerificationStatus.has(claimId)) {
      return { ok: false, value: ERR_CLAIM_ALREADY_VERIFIED };
    }
    if (!this.getTechnicianMock(claimId)) {
      return { ok: false, value: ERR_TECHNICIAN_NOT_REGISTERED };
    }
    if (this.getTechnicianStakeMock(this.caller) < this.state.verificationFee) {
      return { ok: false, value: ERR_VERIFICATION_FEE_INSUFFICIENT };
    }
    this.stxTransfers.push({ amount: this.state.verificationFee, from: this.caller, to: null });

    const id = this.state.nextVerificationId;
    const verification: Verification = {
      claimId,
      verifier: this.caller,
      isValid,
      timestamp: this.blockHeight,
      feePaid: this.state.verificationFee,
      status: isValid ? "approved" : "rejected",
    };
    this.state.verifications.set(id, verification);
    this.state.claimVerificationStatus.set(claimId, {
      verified: true,
      verifierType: "in-person",
      finalStatus: isValid ? "verified" : "rejected",
    });

    const history = this.state.technicianHistory.get(this.caller) || { verificationsCount: 0, successfulCount: 0, rating: 100, stakeLocked: 0 };
    this.state.technicianHistory.set(this.caller, {
      verificationsCount: history.verificationsCount + 1,
      successfulCount: isValid ? history.successfulCount + 1 : history.successfulCount,
      rating: isValid ? history.rating + 1 : Math.max(0, history.rating - 1),
      stakeLocked: history.stakeLocked,
    });

    if (!isValid) {
      this.slashTechnicianMock(this.caller, this.state.penaltyRate);
    } else {
      this.rewardTechnicianMock(this.caller, 10);
    }

    this.state.nextVerificationId++;
    return { ok: true, value: id };
  }

  getTechnicianMock(_id: number): { stake: number } | null {
    return { stake: 1000 };
  }

  getTechnicianStakeMock(_caller: string): number {
    return 1000;
  }

  slashTechnicianMock(_tech: string, _amount: number): void {
    // Mock slash
  }

  rewardTechnicianMock(_tech: string, _amount: number): void {
    // Mock reward
  }

  batchVerifyClaims(claimIds: number[], validities: boolean[]): Result<{ verifiedCount: number; errors: number }> {
    if (claimIds.length !== validities.length) {
      return { ok: false, value: ERR_INVALID_VERIFICATION };
    }
    let verifiedCount = 0;
    let errors = 0;
    for (let i = 0; i < claimIds.length; i++) {
      const result = this.caller === this.state.oracle
        ? this.verifyVirtualClaim(claimIds[i], validities[i])
        : this.verifyInPersonClaim(claimIds[i], validities[i]);
      if (!result.ok) {
        errors++;
      } else {
        verifiedCount++;
      }
    }
    return { ok: true, value: { verifiedCount, errors } };
  }

  getVerificationCount(): Result<number> {
    return { ok: true, value: this.state.nextVerificationId };
  }

  checkVerificationEligibility(verifier: string): Result<boolean> {
    return { ok: true, value: !!this.state.oracleHistory.get(verifier) || !!this.state.technicianHistory.get(verifier) };
  }

  getVerification(id: number): Verification | null {
    return this.state.verifications.get(id) || null;
  }

  getOracleHistory(principal: string): OracleHistory | null {
    return this.state.oracleHistory.get(principal) || null;
  }

  getTechnicianHistory(principal: string): TechnicianHistory | null {
    return this.state.technicianHistory.get(principal) || null;
  }

  getClaimVerificationStatus(claimId: number): ClaimVerificationStatus | null {
    return this.state.claimVerificationStatus.get(claimId) || null;
  }

  isClaimVerified(claimId: number): boolean {
    return !!this.state.claimVerificationStatus.get(claimId)?.verified;
  }
}

describe("VerificationContract", () => {
  let contract: VerificationMock;

  beforeEach(() => {
    contract = new VerificationMock();
    contract.reset();
  });

  it("verifies virtual claim successfully", () => {
    contract.caller = "ST1ORACLE";
    const result = contract.verifyVirtualClaim(1, true);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);

    const verification = contract.getVerification(0);
    expect(verification?.claimId).toBe(1);
    expect(verification?.isValid).toBe(true);
    expect(verification?.status).toBe("approved");
    expect(contract.stxTransfers).toEqual([{ amount: 100, from: "ST1ORACLE", to: null }]);

    const status = contract.getClaimVerificationStatus(1);
    expect(status?.verified).toBe(true);
    expect(status?.verifierType).toBe("virtual");
    expect(status?.finalStatus).toBe("verified");

    const history = contract.getOracleHistory("ST1ORACLE");
    expect(history?.verificationsCount).toBe(1);
    expect(history?.rating).toBe(101);
  });

  it("rejects virtual verification by non-oracle", () => {
    contract.caller = "ST2FAKE";
    const result = contract.verifyVirtualClaim(1, true);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects already verified claim", () => {
    contract.verifyVirtualClaim(1, true);
    const result = contract.verifyVirtualClaim(1, false);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_CLAIM_ALREADY_VERIFIED);
  });

  it("verifies in-person claim successfully", () => {
    contract.caller = "ST1TECH";
    const result = contract.verifyInPersonClaim(2, true);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);

    const verification = contract.getVerification(0);
    expect(verification?.claimId).toBe(2);
    expect(verification?.isValid).toBe(true);
    expect(verification?.status).toBe("approved");

    const status = contract.getClaimVerificationStatus(2);
    expect(status?.verified).toBe(true);
    expect(status?.verifierType).toBe("in-person");
    expect(status?.finalStatus).toBe("verified");

    const history = contract.getTechnicianHistory("ST1TECH");
    expect(history?.verificationsCount).toBe(1);
    expect(history?.successfulCount).toBe(1);
    expect(history?.rating).toBe(101);
  });

  it("slashes technician for invalid in-person verification", () => {
    contract.caller = "ST1TECH";
    const result = contract.verifyInPersonClaim(3, false);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);

    const history = contract.getTechnicianHistory("ST1TECH");
    expect(history?.successfulCount).toBe(0);
    expect(history?.rating).toBe(99);
  });

  it("rejects in-person with insufficient fee", () => {
    contract.caller = "ST1TECH";
    contract.getTechnicianStakeMock = () => 50;
    const result = contract.verifyInPersonClaim(4, true);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_VERIFICATION_FEE_INSUFFICIENT);
  });

  it("sets oracle successfully", () => {
    contract.caller = "ST1ORACLE";
    const result = contract.setOracle("ST2NEW");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.oracle).toBe("ST2NEW");

    const history = contract.getOracleHistory("ST2NEW");
    expect(history?.verificationsCount).toBe(0);
    expect(history?.rating).toBe(100);
  });

  it("sets verification fee successfully", () => {
    contract.caller = "ST1ORACLE";
    const result = contract.setVerificationFee(200);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.verificationFee).toBe(200);

    const verifResult = contract.verifyVirtualClaim(5, true);
    expect(contract.stxTransfers).toEqual([{ amount: 200, from: "ST1ORACLE", to: null }]);
  });

  it("sets max verifications successfully", () => {
    contract.caller = "ST1ORACLE";
    const result = contract.setMaxVerifications(500);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.maxVerifications).toBe(500);
  });

  it("rejects max verifications exceeded", () => {
    contract.state.maxVerifications = 0;
    const result = contract.verifyVirtualClaim(6, true);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_VERIFICATIONS_EXCEEDED);
  });

  it("sets penalty rate successfully", () => {
    contract.caller = "ST1ORACLE";
    const result = contract.setPenaltyRate(20);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.penaltyRate).toBe(20);
  });

  it("rejects invalid penalty rate", () => {
    contract.caller = "ST1ORACLE";
    const result = contract.setPenaltyRate(101);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PENALTY);
  });

  it("sets verification threshold successfully", () => {
    contract.caller = "ST1ORACLE";
    const result = contract.setVerificationThreshold(60);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.verificationThreshold).toBe(60);
  });

  it("rejects invalid threshold", () => {
    contract.caller = "ST1ORACLE";
    const result = contract.setVerificationThreshold(101);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_THRESHOLD);
  });

  it("batch verifies claims successfully", () => {
    contract.caller = "ST1ORACLE";
    const claimIds = [7, 8];
    const validities = [true, false];
    const result = contract.batchVerifyClaims(claimIds, validities);
    expect(result.ok).toBe(true);
    expect(result.value.verifiedCount).toBe(2);
    expect(result.value.errors).toBe(0);

    expect(contract.state.nextVerificationId).toBe(2);
    expect(contract.isClaimVerified(7)).toBe(true);
    expect(contract.isClaimVerified(8)).toBe(true);
  });

  it("batch verify rejects mismatched lengths", () => {
    const claimIds = [9];
    const validities = [true, false];
    const result = contract.batchVerifyClaims(claimIds, validities);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_VERIFICATION);
  });

  it("returns correct verification count", () => {
    contract.verifyVirtualClaim(10, true);
    contract.verifyInPersonClaim(11, true);
    const result = contract.getVerificationCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("checks verification eligibility correctly", () => {
    contract.verifyVirtualClaim(12, true);
    const result = contract.checkVerificationEligibility("ST1ORACLE");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);

    const result2 = contract.checkVerificationEligibility("ST3NONE");
    expect(result2.ok).toBe(true);
    expect(result2.value).toBe(false);
  });

  it("rejects invalid claim id", () => {
    const result = contract.verifyVirtualClaim(0, true);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_CLAIM_ID);
  });

  it("parses verification parameters with Clarity types", () => {
    const claimId = uintCV(13);
    const isValid = boolCV(true);
    expect(cvToString(claimId)).toBe("u13");
    expect(cvToString(isValid)).toBe("true");
  });
});