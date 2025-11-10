import { describe, it, expect, beforeEach } from "vitest";
import { uintCV, principalCV, noneCV, someCV, tupleCV, bufferCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INSUFFICIENT_BALANCE = 101;
const ERR_LOCKED = 102;
const ERR_MINT_PAUSED = 103;
const ERR_INVALID_AMOUNT = 104;
const ERR_ALREADY_LOCKED = 105;
const ERR_INVALID_TIMESTAMP = 106;

interface LockedBalance {
  amount: number;
  unlockHeight: number;
}

interface LockDetails {
  lock: string;
  timestamp: number;
  duration: number;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class CompensationTokenMock {
  state: {
    admin: string;
    totalSupply: number;
    mintPaused: boolean;
    tokenLock: string;
    lockTimestamp: number;
    lockDuration: number;
    balances: Map<string, number>;
    allowances: Map<string, number>;
    lockedBalances: Map<string, LockedBalance>;
  } = {
    admin: "ST1TEST",
    totalSupply: 0,
    mintPaused: false,
    tokenLock: "ST1TEST",
    lockTimestamp: 0,
    lockDuration: 0,
    balances: new Map(),
    allowances: new Map(),
    lockedBalances: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      admin: "ST1TEST",
      totalSupply: 0,
      mintPaused: false,
      tokenLock: "ST1TEST",
      lockTimestamp: 0,
      lockDuration: 0,
      balances: new Map(),
      allowances: new Map(),
      lockedBalances: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
  }

  getBalance(account: string): Result<number> {
    const balance = this.state.balances.get(account) || 0;
    const locked = this.getLockedBalance(account).value;
    return { ok: true, value: balance - locked };
  }

  getTotalSupply(): Result<number> {
    return { ok: true, value: this.state.totalSupply };
  }

  getAllowance(owner: string, spender: string): Result<number> {
    const key = `${owner}:${spender}`;
    return { ok: true, value: this.state.allowances.get(key) || 0 };
  }

  getLockedBalance(account: string): Result<number> {
    const entry = this.state.lockedBalances.get(account);
    if (!entry || this.blockHeight >= entry.unlockHeight) {
      return { ok: true, value: 0 };
    }
    return { ok: true, value: entry.amount };
  }

  isMintingPaused(): Result<boolean> {
    return { ok: true, value: this.state.mintPaused };
  }

  getLockDetails(): Result<LockDetails> {
    return {
      ok: true,
      value: {
        lock: this.state.tokenLock,
        timestamp: this.state.lockTimestamp,
        duration: this.state.lockDuration,
      },
    };
  }

  transfer(recipient: string, amount: number, memo: Buffer | null): Result<boolean> {
    if (amount <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };
    const available = this.getBalance(this.caller).value;
    if (available < amount) return { ok: false, value: ERR_INSUFFICIENT_BALANCE };
    const senderBalance = this.state.balances.get(this.caller) || 0;
    const recipientBalance = this.state.balances.get(recipient) || 0;
    this.state.balances.set(this.caller, senderBalance - amount);
    this.state.balances.set(recipient, recipientBalance + amount);
    return { ok: true, value: true };
  }

  approve(spender: string, amount: number): Result<boolean> {
    if (amount <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };
    const key = `${this.caller}:${spender}`;
    this.state.allowances.set(key, amount);
    return { ok: true, value: true };
  }

  transferFrom(owner: string, recipient: string, amount: number): Result<boolean> {
    if (amount <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };
    const key = `${owner}:${this.caller}`;
    const allowance = this.state.allowances.get(key) || 0;
    const available = this.getBalance(owner).value;
    if (allowance < amount || available < amount) {
      return { ok: false, value: ERR_INSUFFICIENT_BALANCE };
    }
    const ownerBalance = this.state.balances.get(owner) || 0;
    const recipientBalance = this.state.balances.get(recipient) || 0;
    this.state.balances.set(owner, ownerBalance - amount);
    this.state.balances.set(recipient, recipientBalance + amount);
    this.state.allowances.set(key, allowance - amount);
    return { ok: true, value: true };
  }

  mint(amount: number, recipient: string): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (this.state.mintPaused) return { ok: false, value: ERR_MINT_PAUSED };
    if (amount <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };
    const recipientBalance = this.state.balances.get(recipient) || 0;
    this.state.balances.set(recipient, recipientBalance + amount);
    this.state.totalSupply += amount;
    return { ok: true, value: true };
  }

  burn(amount: number, owner: string): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (amount <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };
    const available = this.getBalance(owner).value;
    if (available < amount) return { ok: false, value: ERR_INSUFFICIENT_BALANCE };
    const ownerBalance = this.state.balances.get(owner) || 0;
    this.state.balances.set(owner, ownerBalance - amount);
    this.state.totalSupply -= amount;
    return { ok: true, value: true };
  }

  pauseMinting(paused: boolean): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    this.state.mintPaused = paused;
    return { ok: true, value: true };
  }

  lockTokens(amount: number, duration: number): Result<boolean> {
    if (amount <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };
    if (this.state.lockedBalances.has(this.caller)) return { ok: false, value: ERR_ALREADY_LOCKED };
    const balance = this.state.balances.get(this.caller) || 0;
    if (balance < amount) return { ok: false, value: ERR_INSUFFICIENT_BALANCE };
    this.state.lockedBalances.set(this.caller, { amount, unlockHeight: this.blockHeight + duration });
    return { ok: true, value: true };
  }

  unlockTokens(): Result<boolean> {
    const entry = this.state.lockedBalances.get(this.caller);
    if (!entry) return { ok: false, value: ERR_INSUFFICIENT_BALANCE };
    if (this.blockHeight < entry.unlockHeight) return { ok: false, value: ERR_LOCKED };
    this.state.lockedBalances.delete(this.caller);
    return { ok: true, value: true };
  }

  setTokenLock(newLock: string, timestamp: number, duration: number): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (timestamp < this.blockHeight) return { ok: false, value: ERR_INVALID_TIMESTAMP };
    this.state.tokenLock = newLock;
    this.state.lockTimestamp = timestamp;
    this.state.lockDuration = duration;
    return { ok: true, value: true };
  }

  setAdmin(newAdmin: string): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    this.state.admin = newAdmin;
    return { ok: true, value: true };
  }
}

describe("CompensationToken", () => {
  let contract: CompensationTokenMock;

  beforeEach(() => {
    contract = new CompensationTokenMock();
    contract.reset();
  });

  it("mints tokens successfully", () => {
    const result = contract.mint(1000, "ST2TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.getBalance("ST2TEST").value).toBe(1000);
    expect(contract.getTotalSupply().value).toBe(1000);
  });

  it("rejects mint by non-admin", () => {
    contract.caller = "ST2FAKE";
    const result = contract.mint(1000, "ST2TEST");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects mint when paused", () => {
    contract.pauseMinting(true);
    const result = contract.mint(1000, "ST2TEST");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MINT_PAUSED);
  });

  it("transfers tokens successfully", () => {
    contract.mint(1000, "ST1TEST");
    const result = contract.transfer("ST2TEST", 500, null);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.getBalance("ST1TEST").value).toBe(500);
    expect(contract.getBalance("ST2TEST").value).toBe(500);
  });

  it("rejects transfer with insufficient balance", () => {
    contract.mint(100, "ST1TEST");
    const result = contract.transfer("ST2TEST", 200, null);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INSUFFICIENT_BALANCE);
  });

  it("approves and transfers from successfully", () => {
    contract.mint(1000, "ST1TEST");
    contract.approve("ST3SPENDER", 500);
    contract.caller = "ST3SPENDER";
    const result = contract.transferFrom("ST1TEST", "ST2TEST", 300);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.getBalance("ST1TEST").value).toBe(700);
    expect(contract.getBalance("ST2TEST").value).toBe(300);
    expect(contract.getAllowance("ST1TEST", "ST3SPENDER").value).toBe(200);
  });

  it("rejects transfer-from with insufficient allowance", () => {
    contract.mint(1000, "ST1TEST");
    contract.approve("ST3SPENDER", 200);
    contract.caller = "ST3SPENDER";
    const result = contract.transferFrom("ST1TEST", "ST2TEST", 300);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INSUFFICIENT_BALANCE);
  });

  it("burns tokens successfully", () => {
    contract.mint(1000, "ST1TEST");
    const result = contract.burn(300, "ST1TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.getBalance("ST1TEST").value).toBe(700);
    expect(contract.getTotalSupply().value).toBe(700);
  });

  it("rejects burn by non-admin", () => {
    contract.mint(1000, "ST1TEST");
    contract.caller = "ST2FAKE";
    const result = contract.burn(300, "ST1TEST");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("locks tokens successfully", () => {
    contract.mint(1000, "ST1TEST");
    const result = contract.lockTokens(500, 10);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.getLockedBalance("ST1TEST").value).toBe(500);
    expect(contract.getBalance("ST1TEST").value).toBe(500);
  });

  it("rejects lock with insufficient balance", () => {
    contract.mint(100, "ST1TEST");
    const result = contract.lockTokens(200, 10);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INSUFFICIENT_BALANCE);
  });

  it("rejects lock when already locked", () => {
    contract.mint(1000, "ST1TEST");
    contract.lockTokens(500, 10);
    const result = contract.lockTokens(200, 10);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ALREADY_LOCKED);
  });

  it("unlocks tokens successfully", () => {
    contract.mint(1000, "ST1TEST");
    contract.lockTokens(500, 10);
    contract.blockHeight = 10;
    const result = contract.unlockTokens();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.getLockedBalance("ST1TEST").value).toBe(0);
    expect(contract.getBalance("ST1TEST").value).toBe(1000);
  });

  it("rejects unlock before time", () => {
    contract.mint(1000, "ST1TEST");
    contract.lockTokens(500, 10);
    contract.blockHeight = 5;
    const result = contract.unlockTokens();
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_LOCKED);
  });

  it("sets token lock successfully", () => {
    contract.setTokenLock("ST2TEST", 100, 50);
    const result = contract.getLockDetails();
    expect(result.ok).toBe(true);
    expect(result.value).toEqual({ lock: "ST2TEST", timestamp: 100, duration: 50 });
  });

  it("rejects token lock with invalid timestamp", () => {
    contract.blockHeight = 200;
    const result = contract.setTokenLock("ST2TEST", 100, 50);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_TIMESTAMP);
  });

  it("sets admin successfully", () => {
    const result = contract.setAdmin("ST2TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.admin).toBe("ST2TEST");
  });

  it("rejects set admin by non-admin", () => {
    contract.caller = "ST2FAKE";
    const result = contract.setAdmin("ST3TEST");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });
});