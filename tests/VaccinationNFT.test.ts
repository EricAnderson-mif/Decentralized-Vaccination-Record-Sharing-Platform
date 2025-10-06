import { describe, it, expect, beforeEach } from "vitest";
import { stringUtf8CV, uintCV, bufferCV, principalCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 200;
const ERR_NOT_OWNER = 202;
const ERR_INVALID_HASH = 203;
const ERR_INVALID_VACCINE_TYPE = 204;
const ERR_INVALID_DOSE = 205;
const ERR_INVALID_EXPIRY = 206;
const ERR_INVALID_BATCH = 207;
const ERR_INVALID_LOCATION = 208;
const ERR_INVALID_RECIPIENT = 209;
const ERR_NFT_NOT_FOUND = 211;
const ERR_AUTHORITY_NOT_VERIFIED = 213;
const ERR_INVALID_UPDATE_PARAM = 214;
const ERR_MAX_NFTS_EXCEEDED = 215;
const ERR_INVALID_MANUFACTURER = 219;
const ERR_INVALID_PROOF = 220;

interface NFT {
  hash: Uint8Array;
  issuer: string;
  timestamp: number;
  vaccineType: string;
  dose: number;
  expiry: number;
  batch: string;
  location: string;
  status: boolean;
  manufacturer: string;
  proof: Uint8Array;
}

interface NFTUpdate {
  updateHash: Uint8Array;
  updateExpiry: number;
  updateTimestamp: number;
  updater: string;
}

interface Result<T> {
  ok: boolean;
  value: T | number;
}

class VaccinationNFTContractMock {
  state: {
    nextNftId: number;
    maxNfts: number;
    mintFee: number;
    authorityContract: string | null;
    nfts: Map<number, NFT>;
    nftUpdates: Map<number, NFTUpdate>;
    owners: Map<number, string>;
  } = {
    nextNftId: 1,
    maxNfts: 100000,
    mintFee: 500,
    authorityContract: null,
    nfts: new Map(),
    nftUpdates: new Map(),
    owners: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];
  prints: Array<{ event: string; id: number; to?: string }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextNftId: 1,
      maxNfts: 100000,
      mintFee: 500,
      authorityContract: null,
      nfts: new Map(),
      nftUpdates: new Map(),
      owners: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.stxTransfers = [];
    this.prints = [];
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (contractPrincipal === "SP000000000000000000002Q6VF78") {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (this.state.authorityContract !== null) {
      return { ok: false, value: ERR_AUTHORITY_NOT_VERIFIED };
    }
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setMaxNfts(newMax: number): Result<boolean> {
    if (newMax <= 0) return { ok: false, value: ERR_INVALID_UPDATE_PARAM };
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_VERIFIED };
    this.state.maxNfts = newMax;
    return { ok: true, value: true };
  }

  setMintFee(newFee: number): Result<boolean> {
    if (newFee < 0) return { ok: false, value: ERR_INVALID_UPDATE_PARAM };
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_VERIFIED };
    this.state.mintFee = newFee;
    return { ok: true, value: true };
  }

  mint(
    recipient: string,
    hash: Uint8Array,
    vaccineType: string,
    dose: number,
    expiry: number,
    batch: string,
    location: string,
    manufacturer: string,
    proof: Uint8Array
  ): Result<number> {
    if (this.state.nextNftId >= this.state.maxNfts) return { ok: false, value: ERR_MAX_NFTS_EXCEEDED };
    if (hash.length !== 32) return { ok: false, value: ERR_INVALID_HASH };
    if (vaccineType.length === 0 || vaccineType.length > 50) return { ok: false, value: ERR_INVALID_VACCINE_TYPE };
    if (dose <= 0 || dose > 5) return { ok: false, value: ERR_INVALID_DOSE };
    if (expiry <= this.blockHeight) return { ok: false, value: ERR_INVALID_EXPIRY };
    if (batch.length === 0 || batch.length > 50) return { ok: false, value: ERR_INVALID_BATCH };
    if (location.length === 0 || location.length > 100) return { ok: false, value: ERR_INVALID_LOCATION };
    if (manufacturer.length === 0 || manufacturer.length > 100) return { ok: false, value: ERR_INVALID_MANUFACTURER };
    if (proof.length !== 64) return { ok: false, value: ERR_INVALID_PROOF };
    if (recipient === this.caller) return { ok: false, value: ERR_INVALID_RECIPIENT };
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_VERIFIED };

    this.stxTransfers.push({ amount: this.state.mintFee, from: this.caller, to: this.state.authorityContract });

    const id = this.state.nextNftId;
    const nft: NFT = {
      hash,
      issuer: this.caller,
      timestamp: this.blockHeight,
      vaccineType,
      dose,
      expiry,
      batch,
      location,
      status: true,
      manufacturer,
      proof,
    };
    this.state.nfts.set(id, nft);
    this.state.owners.set(id, recipient);
    this.state.nextNftId++;
    this.prints.push({ event: "nft-minted", id });
    return { ok: true, value: id };
  }

  getNft(id: number): NFT | null {
    return this.state.nfts.get(id) || null;
  }

  getOwner(id: number): string | null {
    return this.state.owners.get(id) || null;
  }

  transfer(id: number, recipient: string): Result<boolean> {
    const owner = this.state.owners.get(id);
    if (!owner) return { ok: false, value: ERR_NFT_NOT_FOUND };
    if (this.caller !== owner) return { ok: false, value: ERR_NOT_OWNER };
    if (recipient === this.caller) return { ok: false, value: ERR_INVALID_RECIPIENT };
    this.state.owners.set(id, recipient);
    this.prints.push({ event: "nft-transferred", id, to: recipient });
    return { ok: true, value: true };
  }

  updateNft(id: number, updateHash: Uint8Array, updateExpiry: number): Result<boolean> {
    const nft = this.state.nfts.get(id);
    if (!nft) return { ok: false, value: ERR_NFT_NOT_FOUND };
    if (nft.issuer !== this.caller) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (updateHash.length !== 32) return { ok: false, value: ERR_INVALID_HASH };
    if (updateExpiry <= this.blockHeight) return { ok: false, value: ERR_INVALID_EXPIRY };
    const updated: NFT = {
      ...nft,
      hash: updateHash,
      timestamp: this.blockHeight,
      expiry: updateExpiry,
    };
    this.state.nfts.set(id, updated);
    this.state.nftUpdates.set(id, {
      updateHash,
      updateExpiry,
      updateTimestamp: this.blockHeight,
      updater: this.caller,
    });
    this.prints.push({ event: "nft-updated", id });
    return { ok: true, value: true };
  }

  burn(id: number): Result<boolean> {
    const owner = this.state.owners.get(id);
    if (!owner) return { ok: false, value: ERR_NFT_NOT_FOUND };
    if (this.caller !== owner) return { ok: false, value: ERR_NOT_OWNER };
    this.state.nfts.delete(id);
    this.state.nftUpdates.delete(id);
    this.state.owners.delete(id);
    this.prints.push({ event: "nft-burned", id });
    return { ok: true, value: true };
  }

  getNftCount(): Result<number> {
    return { ok: true, value: this.state.nextNftId };
  }
}

describe("VaccinationNFTContract", () => {
  let contract: VaccinationNFTContractMock;

  beforeEach(() => {
    contract = new VaccinationNFTContractMock();
    contract.reset();
  });

  it("mints an NFT successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    const result = contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(1);
    const nft = contract.getNft(1);
    expect(nft?.vaccineType).toBe("COVID-19");
    expect(nft?.dose).toBe(1);
    expect(nft?.expiry).toBe(1000);
    expect(nft?.batch).toBe("BATCH001");
    expect(nft?.location).toBe("ClinicA");
    expect(nft?.manufacturer).toBe("Pfizer");
    expect(contract.getOwner(1)).toBe("ST3RECIP");
    expect(contract.stxTransfers).toEqual([{ amount: 500, from: "ST1TEST", to: "ST2TEST" }]);
    expect(contract.prints).toEqual([{ event: "nft-minted", id: 1 }]);
  });

  it("rejects mint without authority contract", () => {
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    const result = contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_AUTHORITY_NOT_VERIFIED);
  });

  it("rejects invalid hash", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(31).fill(1);
    const proof = new Uint8Array(64).fill(2);
    const result = contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_HASH);
  });

  it("rejects invalid vaccine type", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    const result = contract.mint(
      "ST3RECIP",
      hash,
      "",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_VACCINE_TYPE);
  });

  it("rejects invalid dose", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    const result = contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      0,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_DOSE);
  });

  it("rejects invalid expiry", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    const result = contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      0,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_EXPIRY);
  });

  it("rejects invalid batch", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    const result = contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "",
      "ClinicA",
      "Pfizer",
      proof
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_BATCH);
  });

  it("rejects invalid location", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    const result = contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "",
      "Pfizer",
      proof
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_LOCATION);
  });

  it("rejects invalid manufacturer", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    const result = contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "",
      proof
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_MANUFACTURER);
  });

  it("rejects invalid proof", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(63).fill(2);
    const result = contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PROOF);
  });

  it("rejects mint to self", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    const result = contract.mint(
      "ST1TEST",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_RECIPIENT);
  });

  it("transfers NFT successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    contract.caller = "ST3RECIP";
    const result = contract.transfer(1, "ST4NEW");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.getOwner(1)).toBe("ST4NEW");
    expect(contract.prints).toContainEqual({ event: "nft-transferred", id: 1, to: "ST4NEW" });
  });

  it("rejects transfer by non-owner", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    contract.caller = "ST4FAKE";
    const result = contract.transfer(1, "ST5NEW");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_OWNER);
  });

  it("rejects transfer to self", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    contract.caller = "ST3RECIP";
    const result = contract.transfer(1, "ST3RECIP");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_RECIPIENT);
  });

  it("updates NFT successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    const updateHash = new Uint8Array(32).fill(3);
    const result = contract.updateNft(1, updateHash, 2000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const nft = contract.getNft(1);
    expect(nft?.hash).toEqual(updateHash);
    expect(nft?.expiry).toBe(2000);
    const update = contract.state.nftUpdates.get(1);
    expect(update?.updateHash).toEqual(updateHash);
    expect(update?.updateExpiry).toBe(2000);
    expect(update?.updater).toBe("ST1TEST");
    expect(contract.prints).toContainEqual({ event: "nft-updated", id: 1 });
  });

  it("rejects update by non-issuer", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    contract.caller = "ST4FAKE";
    const updateHash = new Uint8Array(32).fill(3);
    const result = contract.updateNft(1, updateHash, 2000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects invalid update hash", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    const updateHash = new Uint8Array(31).fill(3);
    const result = contract.updateNft(1, updateHash, 2000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_HASH);
  });

  it("rejects invalid update expiry", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    const updateHash = new Uint8Array(32).fill(3);
    const result = contract.updateNft(1, updateHash, 0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_EXPIRY);
  });

  it("burns NFT successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    contract.caller = "ST3RECIP";
    const result = contract.burn(1);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.getNft(1)).toBeNull();
    expect(contract.getOwner(1)).toBeNull();
    expect(contract.state.nftUpdates.get(1)).toBeUndefined();
    expect(contract.prints).toContainEqual({ event: "nft-burned", id: 1 });
  });

  it("rejects burn by non-owner", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    contract.caller = "ST4FAKE";
    const result = contract.burn(1);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_OWNER);
  });

  it("sets mint fee successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setMintFee(1000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.mintFee).toBe(1000);
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    expect(contract.stxTransfers).toEqual([{ amount: 1000, from: "ST1TEST", to: "ST2TEST" }]);
  });

  it("rejects mint fee change without authority", () => {
    const result = contract.setMintFee(1000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_AUTHORITY_NOT_VERIFIED);
  });

  it("returns correct NFT count", () => {
    contract.setAuthorityContract("ST2TEST");
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    const hash2 = new Uint8Array(32).fill(3);
    contract.mint(
      "ST4RECIP",
      hash2,
      "Flu",
      1,
      500,
      "BATCH002",
      "ClinicB",
      "Moderna",
      proof
    );
    const result = contract.getNftCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(3);
  });

  it("rejects mint when max NFTs exceeded", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.state.maxNfts = 1;
    const hash = new Uint8Array(32).fill(1);
    const proof = new Uint8Array(64).fill(2);
    contract.mint(
      "ST3RECIP",
      hash,
      "COVID-19",
      1,
      1000,
      "BATCH001",
      "ClinicA",
      "Pfizer",
      proof
    );
    const hash2 = new Uint8Array(32).fill(3);
    const result = contract.mint(
      "ST4RECIP",
      hash2,
      "Flu",
      1,
      500,
      "BATCH002",
      "ClinicB",
      "Moderna",
      proof
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_NFTS_EXCEEDED);
  });

  it("sets authority contract successfully", () => {
    const result = contract.setAuthorityContract("ST2TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.authorityContract).toBe("ST2TEST");
  });

  it("rejects invalid authority contract", () => {
    const result = contract.setAuthorityContract("SP000000000000000000002Q6VF78");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });
});