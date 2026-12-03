const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");

const id = (s) => ethers.encodeBytes32String(s);
const ZERO = ethers.ZeroHash;

const RVM = id("RVM-ORCHID-001");
const ALICE = id("alice");
const BOB = id("bob");
const CODE_ALICE = id("ALICE10");
const CODE_BOB = id("BOB10");
const S1 = id("session-1");
const S2 = id("session-2");
const R1 = id("redeem-1");

describe("GreenAfrica", function () {
  async function deploy() {
    const [owner, operator, stranger, newOwner] = await ethers.getSigners();
    const GreenAfrica = await ethers.getContractFactory("GreenAfrica");
    const ga = await GreenAfrica.deploy();
    return { ga, owner, operator, stranger, newOwner };
  }

  async function deployWithData() {
    const ctx = await deploy();
    const { ga, operator } = ctx;
    await ga.setOperator(operator.address, true);
    await ga.connect(operator).registerRVM(RVM, 6_430_000, 3_550_000, "iFitness Orchid", "ipfs://meta");
    await ga.connect(operator).registerRecycler(ALICE, CODE_ALICE, ZERO);
    await ga.connect(operator).registerRecycler(BOB, CODE_BOB, CODE_ALICE);
    return ctx;
  }

  describe("deployment", function () {
    it("sets the deployer as owner, unpaused, 10% referral", async function () {
      const { ga, owner } = await loadFixture(deploy);
      expect(await ga.owner()).to.equal(owner.address);
      expect(await ga.paused()).to.equal(false);
      expect(await ga.referralBps()).to.equal(1000);
    });
  });

  describe("access control", function () {
    it("only owner can pause, set operators, set referral bps, transfer ownership", async function () {
      const { ga, stranger } = await loadFixture(deploy);
      await expect(ga.connect(stranger).setPaused(true)).to.be.revertedWith("Not owner");
      await expect(ga.connect(stranger).setOperator(stranger.address, true)).to.be.revertedWith("Not owner");
      await expect(ga.connect(stranger).setReferralBps(500)).to.be.revertedWith("Not owner");
      await expect(ga.connect(stranger).transferOwnership(stranger.address)).to.be.revertedWith("Not owner");
    });

    it("operators can write but cannot administer", async function () {
      const { ga, operator, stranger } = await loadFixture(deployWithData);
      await expect(ga.connect(operator).setOperator(stranger.address, true)).to.be.revertedWith("Not owner");
      await expect(ga.connect(operator).setPaused(true)).to.be.revertedWith("Not owner");
    });

    it("strangers cannot write", async function () {
      const { ga, stranger } = await loadFixture(deployWithData);
      await expect(ga.connect(stranger).registerRVM(id("X"), 0, 0, "x", "")).to.be.revertedWith("Not authorized");
      await expect(ga.connect(stranger).registerRecycler(id("x"), ZERO, ZERO)).to.be.revertedWith("Not authorized");
      await expect(ga.connect(stranger).recordDeposit(ALICE, RVM, 1, 10, "", S1)).to.be.revertedWith("Not authorized");
      await expect(ga.connect(stranger).adjustPoints(ALICE, 10, "x")).to.be.revertedWith("Not authorized");
      await expect(ga.connect(stranger).redeemPoints(ALICE, 1, "AIRTIME", "080", R1)).to.be.revertedWith("Not authorized");
    });

    it("revoking an operator removes write access", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await expect(ga.setOperator(operator.address, false))
        .to.emit(ga, "AdminUpdated").withArgs(operator.address, false);
      await expect(ga.connect(operator).registerRVM(id("X"), 0, 0, "x", "")).to.be.revertedWith("Not authorized");
    });

    it("transfers ownership and rejects the zero address", async function () {
      const { ga, owner, newOwner } = await loadFixture(deploy);
      await expect(ga.transferOwnership(ethers.ZeroAddress)).to.be.revertedWith("Zero addr");
      await expect(ga.transferOwnership(newOwner.address))
        .to.emit(ga, "OwnerTransferred").withArgs(owner.address, newOwner.address);
      await expect(ga.setPaused(true)).to.be.revertedWith("Not owner");
      await ga.connect(newOwner).setPaused(true);
    });

    it("caps referral bps at 100%", async function () {
      const { ga } = await loadFixture(deploy);
      await expect(ga.setReferralBps(10_001)).to.be.revertedWith("bps > 100%");
      await expect(ga.setReferralBps(2500)).to.emit(ga, "ReferralConfigUpdated").withArgs(2500);
    });
  });

  describe("RVM registry", function () {
    it("registers, rejects duplicates and the zero id", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await expect(ga.connect(operator).registerRVM(RVM, 0, 0, "dup", "")).to.be.revertedWith("RVM exists");
      await expect(ga.connect(operator).registerRVM(ZERO, 0, 0, "zero", "")).to.be.revertedWith("rvmId=0");
      const r = await ga.getRVM(RVM);
      expect(r.exists).to.equal(true);
      expect(r.active).to.equal(true);
      expect(r.name).to.equal("iFitness Orchid");
      expect(await ga.allRVMIds()).to.deep.equal([RVM]);
    });

    it("updates and toggles active status", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await expect(ga.connect(operator).updateRVM(RVM, 1, 2, false, "renamed", "m"))
        .to.emit(ga, "RVMStatusUpdated").withArgs(RVM, false);
      expect((await ga.getRVM(RVM)).name).to.equal("renamed");
      await ga.connect(operator).setRVMActive(RVM, true);
      expect((await ga.getRVM(RVM)).active).to.equal(true);
      await expect(ga.connect(operator).setRVMActive(id("nope"), true)).to.be.revertedWith("RVM !exists");
      await expect(ga.connect(operator).updateRVM(id("nope"), 0, 0, true, "", "")).to.be.revertedWith("RVM !exists");
    });
  });

  describe("recyclers and referrals", function () {
    it("registers a recycler and resolves the referrer from the code", async function () {
      const { ga } = await loadFixture(deployWithData);
      const bob = await ga.getUser(BOB);
      expect(bob.exists).to.equal(true);
      expect(bob.referredBy).to.equal(ALICE);
      expect(await ga.referralCodeToUser(CODE_BOB)).to.equal(BOB);
      expect(await ga.allUserIds()).to.deep.equal([ALICE, BOB]);
    });

    it("rejects duplicate users, zero id and reused codes", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await expect(ga.connect(operator).registerRecycler(ALICE, ZERO, ZERO)).to.be.revertedWith("User exists");
      await expect(ga.connect(operator).registerRecycler(ZERO, ZERO, ZERO)).to.be.revertedWith("recyclerId=0");
      await expect(ga.connect(operator).registerRecycler(id("carol"), CODE_ALICE, ZERO)).to.be.revertedWith("code in use");
    });

    it("ignores an unknown referral code at registration", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await ga.connect(operator).registerRecycler(id("carol"), ZERO, id("UNKNOWN"));
      expect((await ga.getUser(id("carol"))).referredBy).to.equal(ZERO);
    });

    it("setReferrer: allowed before first deposit, blocks self and bad codes", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await expect(ga.connect(operator).setReferrer(ALICE, CODE_ALICE)).to.be.revertedWith("Self ref");
      await expect(ga.connect(operator).setReferrer(ALICE, id("BAD"))).to.be.revertedWith("Bad code");
      await expect(ga.connect(operator).setReferrer(ALICE, CODE_BOB)).to.emit(ga, "ReferrerSet").withArgs(ALICE, BOB);
      await expect(ga.connect(operator).setReferrer(id("ghost"), ZERO)).to.be.revertedWith("User !exists");
    });

    it("setReferrer: locked after first deposit", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await ga.connect(operator).recordDeposit(ALICE, RVM, 1, 10, "", S1);
      await expect(ga.connect(operator).setReferrer(ALICE, CODE_BOB)).to.be.revertedWith("Already recycled");
    });
  });

  describe("recordDeposit", function () {
    it("credits PET and points and emits DepositRecorded", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await expect(ga.connect(operator).recordDeposit(ALICE, RVM, 3, 30, "s3://clip", S1))
        .to.emit(ga, "DepositRecorded").withArgs(ALICE, RVM, 3, 30, "s3://clip", S1, anyValue);
      const a = await ga.getUser(ALICE);
      expect(a.totalPET).to.equal(3);
      expect(a.points).to.equal(30);
      expect(a.hasRecycled).to.equal(true);
      expect(a.firstDepositAt).to.be.greaterThan(0);
    });

    it("pays the referrer once, on the first deposit only", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await expect(ga.connect(operator).recordDeposit(BOB, RVM, 10, 100, "", S1))
        .to.emit(ga, "ReferralPaid").withArgs(ALICE, BOB, 10);
      await expect(ga.connect(operator).recordDeposit(BOB, RVM, 10, 100, "", S2))
        .not.to.emit(ga, "ReferralPaid");
      expect((await ga.getUser(ALICE)).points).to.equal(10);
      expect((await ga.getUser(BOB)).points).to.equal(200);
    });

    it("pays no referral when bps is zero", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await ga.setReferralBps(0);
      await expect(ga.connect(operator).recordDeposit(BOB, RVM, 1, 100, "", S1)).not.to.emit(ga, "ReferralPaid");
    });

    it("validates inputs, user and RVM", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await expect(ga.connect(operator).recordDeposit(ALICE, RVM, 0, 10, "", S1)).to.be.revertedWith("pet=0");
      await expect(ga.connect(operator).recordDeposit(ALICE, RVM, 1, 0, "", S1)).to.be.revertedWith("points=0");
      await expect(ga.connect(operator).recordDeposit(ALICE, RVM, 1, 10, "", ZERO)).to.be.revertedWith("sessionId=0");
      await expect(ga.connect(operator).recordDeposit(id("ghost"), RVM, 1, 10, "", S1)).to.be.revertedWith("User !exists");
      await expect(ga.connect(operator).recordDeposit(ALICE, id("nope"), 1, 10, "", S1)).to.be.revertedWith("RVM invalid");
      await ga.connect(operator).setRVMActive(RVM, false);
      await expect(ga.connect(operator).recordDeposit(ALICE, RVM, 1, 10, "", S1)).to.be.revertedWith("RVM invalid");
    });

    it("is blocked while paused", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await ga.setPaused(true);
      await expect(ga.connect(operator).recordDeposit(ALICE, RVM, 1, 10, "", S1)).to.be.revertedWith("Paused");
    });

    // KNOWN GAP (audit item): sessionId is not checked for uniqueness, so the
    // same session can be recorded twice and double-counted. This test pins the
    // current behaviour; flip it when the contract enforces unique sessions.
    it("KNOWN GAP: accepts a duplicate sessionId", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await ga.connect(operator).recordDeposit(ALICE, RVM, 1, 10, "", S1);
      await ga.connect(operator).recordDeposit(ALICE, RVM, 1, 10, "", S1);
      expect((await ga.getUser(ALICE)).totalPET).to.equal(2);
    });
  });

  describe("adjustPoints", function () {
    it("adds and subtracts, rejecting overdraw", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await expect(ga.connect(operator).adjustPoints(ALICE, 50, "bonus"))
        .to.emit(ga, "PointsAdjusted").withArgs(ALICE, 50, "bonus", 50);
      await ga.connect(operator).adjustPoints(ALICE, -20, "fix");
      expect((await ga.getUser(ALICE)).points).to.equal(30);
      await expect(ga.connect(operator).adjustPoints(ALICE, -31, "x")).to.be.revertedWith("Insufficient");
      await expect(ga.connect(operator).adjustPoints(id("ghost"), 1, "x")).to.be.revertedWith("User !exists");
    });
  });

  describe("redeemPoints", function () {
    it("deducts points and emits PointsRedeemed", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await ga.connect(operator).recordDeposit(ALICE, RVM, 5, 50, "", S1);
      await expect(ga.connect(operator).redeemPoints(ALICE, 20, "AIRTIME", "08000000000", R1))
        .to.emit(ga, "PointsRedeemed").withArgs(ALICE, 20, "AIRTIME", "08000000000", R1, anyValue);
      expect((await ga.getUser(ALICE)).points).to.equal(30);
    });

    it("validates amount, id, user and balance", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await expect(ga.connect(operator).redeemPoints(ALICE, 0, "AIRTIME", "x", R1)).to.be.revertedWith("points=0");
      await expect(ga.connect(operator).redeemPoints(ALICE, 1, "AIRTIME", "x", ZERO)).to.be.revertedWith("redemptionId=0");
      await expect(ga.connect(operator).redeemPoints(id("ghost"), 1, "AIRTIME", "x", R1)).to.be.revertedWith("User !exists");
      await expect(ga.connect(operator).redeemPoints(ALICE, 1, "AIRTIME", "x", R1)).to.be.revertedWith("Insufficient points");
    });

    it("is blocked while paused", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await ga.connect(operator).recordDeposit(ALICE, RVM, 5, 50, "", S1);
      await ga.setPaused(true);
      await expect(ga.connect(operator).redeemPoints(ALICE, 1, "AIRTIME", "x", R1)).to.be.revertedWith("Paused");
    });

    // KNOWN GAP (audit item): redemptionId is not checked for uniqueness.
    it("KNOWN GAP: accepts a duplicate redemptionId", async function () {
      const { ga, operator } = await loadFixture(deployWithData);
      await ga.connect(operator).recordDeposit(ALICE, RVM, 5, 50, "", S1);
      await ga.connect(operator).redeemPoints(ALICE, 10, "AIRTIME", "x", R1);
      await ga.connect(operator).redeemPoints(ALICE, 10, "AIRTIME", "x", R1);
      expect((await ga.getUser(ALICE)).points).to.equal(30);
    });
  });
});
