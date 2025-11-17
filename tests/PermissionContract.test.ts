import { describe, it, expect, beforeEach } from "vitest";
import { Cl } from "@stacks/transactions";

interface Permission {
  owner: string;
  expiry: bigint;
  createdAt: bigint;
}

class PermissionContractMock {
  permissions = new Map<string, Permission>();
  revoked = new Map<string, bigint>();
  nonce = 0n;
  blockHeight = 1000n;

  private key(nftId: bigint, verifier: string) {
    return `${nftId.toString()}-${verifier}`;
  }

  grantPermission(nftId: bigint, verifier: string, expiry: bigint, ownerProof: string) {
    if (ownerProof !== "owner") return { ok: false, value: 100n };
    if (nftId === 0n) return { ok: false, value: 104n };
    if (expiry <= this.blockHeight || expiry > this.blockHeight + 525600n)
      return { ok: false, value: 103n };
    const k = this.key(nftId, verifier);
    if (this.permissions.has(k)) return { ok: false, value: 105n };

    this.permissions.set(k, {
      owner: "owner",
      expiry,
      createdAt: this.blockHeight,
    });
    this.nonce++;
    return { ok: true, value: true };
  }

  hasActivePermission(nftId: bigint, verifier: string) {
    const k = this.key(nftId, verifier);
    const perm = this.permissions.get(k);
    if (!perm) return false;
    if (perm.expiry <= this.blockHeight) return false;
    if (this.revoked.has(k)) return false;
    return true;
  }

  revokePermission(nftId: bigint, verifier: string, caller = "owner") {
    const k = this.key(nftId, verifier);
    const perm = this.permissions.get(k);
    if (!perm) return { ok: false, value: 101n };
    if (perm.owner !== caller) return { ok: false, value: 100n };

    this.permissions.delete(k);
    this.revoked.set(k, this.blockHeight);
    this.nonce++;
    return { ok: true, value: true };
  }

  extendPermission(nftId: bigint, verifier: string, newExpiry: bigint, caller = "owner") {
    const k = this.key(nftId, verifier);
    const perm = this.permissions.get(k);
    if (!perm) return { ok: false, value: 101n };
    if (perm.owner !== caller) return { ok: false, value: 100n };
    if (newExpiry <= this.blockHeight || newExpiry > this.blockHeight + 525600n)
      return { ok: false, value: 103n };
    if (newExpiry <= perm.expiry) return { ok: false, value: 103n };

    this.permissions.set(k, { ...perm, expiry: newExpiry });
    this.nonce++;
    return { ok: true, value: true };
  }
}

describe("PermissionContract", () => {
  let mock: PermissionContractMock;

  beforeEach(() => {
    mock = new PermissionContractMock();
  });

  it("grants permission successfully", () => {
    const res = mock.grantPermission(1n, "verifier1", 2000n, "owner");
    expect(res).toEqual({ ok: true, value: true });
    expect(mock.hasActivePermission(1n, "verifier1")).toBe(true);
  });

  it("prevents granting duplicate permission", () => {
    mock.grantPermission(1n, "verifier1", 2000n, "owner");
    const res = mock.grantPermission(1n, "verifier1", 2500n, "owner");
    expect(res).toEqual({ ok: false, value: 105n });
  });

  it("rejects invalid nft id", () => {
    const res = mock.grantPermission(0n, "verifier1", 2000n, "owner");
    expect(res).toEqual({ ok: false, value: 104n });
  });

  it("rejects expiry in the past", () => {
    const res = mock.grantPermission(1n, "verifier1", 500n, "owner");
    expect(res).toEqual({ ok: false, value: 103n });
  });

  it("rejects expiry too far in future", () => {
    const res = mock.grantPermission(1n, "verifier1", mock.blockHeight + 600000n, "owner");
    expect(res).toEqual({ ok: false, value: 103n });
  });

  it("revokes permission correctly", () => {
    mock.grantPermission(1n, "verifier1", 2000n, "owner");
    const res = mock.revokePermission(1n, "verifier1");
    expect(res).toEqual({ ok: true, value: true });
    expect(mock.hasActivePermission(1n, "verifier1")).toBe(false);
  });

  it("prevents non-owner from revoking", () => {
    mock.grantPermission(1n, "verifier1", 2000n, "owner");
    const res = mock.revokePermission(1n, "verifier1", "attacker");
    expect(res).toEqual({ ok: false, value: 100n });
  });

  it("extends permission successfully", () => {
    mock.grantPermission(1n, "verifier1", 2000n, "owner");
    const res = mock.extendPermission(1n, "verifier1", 3000n);
    expect(res).toEqual({ ok: true, value: true });
  });

  it("fails to extend with same or earlier expiry", () => {
    mock.grantPermission(1n, "verifier1", 2000n, "owner");
    const res = mock.extendPermission(1n, "verifier1", 1800n);
    expect(res).toEqual({ ok: false, value: 103n });
  });

  it("detects expired permissions", () => {
    mock.grantPermission(1n, "verifier1", 1050n, "owner");
    mock.blockHeight = 1100n;
    expect(mock.hasActivePermission(1n, "verifier1")).toBe(false);
  });

  it("detects revoked permissions even if not expired", () => {
    mock.grantPermission(1n, "verifier1", 3000n, "owner");
    mock.revokePermission(1n, "verifier1");
    expect(mock.hasActivePermission(1n, "verifier1")).toBe(false);
  });
});