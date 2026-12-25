import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { signEdgeDownloadUrl } from "./cloud-auth.js";
import { CloudDb, CloudDbError } from "./cloud-db.js";

function createTestDb(overrides?: ConstructorParameters<typeof CloudDb>[0]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "b50-cloud-db-test-"));
  const db = new CloudDb({ dataDir: dir, ...overrides });
  return {
    db,
    cleanup: () => {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function registerOnlineWorker(db: CloudDb, workerId = "macmini-m4", now = Date.now()) {
  db.upsertWorkerHeartbeat({
    workerId,
    hostname: "bakapianos-Mac-mini.local",
    platform: "darwin",
    arch: "arm64",
    encoder: "h264_videotoolbox",
    concurrency: 2,
    status: "idle",
    currentJobId: null,
    now,
  });
}

describe("CloudDb queue, quotas, leases, download limits & EdgeScript signing", () => {
  it("rejects enqueue when no worker is online", () => {
    const { db, cleanup } = createTestDb();
    try {
      assert.throws(
        () =>
          db.enqueueJob({
            id: "cj_offline_1",
            userSub: "u1",
            userDisplayName: "Alice",
            resolution: "1080p",
            fps: 60,
            totalSteps: 52,
            snapshotPath: "/tmp/a.json",
            skinZipPath: null,
            outputFilename: "b50-alice.mp4",
          }),
        (err: unknown) => err instanceof CloudDbError && err.status === 503 && err.code === "NO_ONLINE_WORKER",
      );
    } finally {
      cleanup();
    }
  });

  it("enqueues in FIFO order, tracks queue position, and atomically claims without conflict", () => {
    const { db, cleanup } = createTestDb();
    try {
      const t0 = 1_750_000_000_000;
      registerOnlineWorker(db, "w1", t0);
      registerOnlineWorker(db, "w2", t0);

      db.enqueueJob({
        id: "cj_1",
        userSub: "u1",
        userDisplayName: "U1",
        resolution: "1080p",
        fps: 60,
        totalSteps: 10,
        snapshotPath: "/tmp/1.json",
        skinZipPath: null,
        outputFilename: "u1.mp4",
        now: t0 + 10,
      });
      db.enqueueJob({
        id: "cj_2",
        userSub: "u2",
        userDisplayName: "U2",
        resolution: "720p",
        fps: 30,
        totalSteps: 10,
        snapshotPath: "/tmp/2.json",
        skinZipPath: null,
        outputFilename: "u2.mp4",
        now: t0 + 20,
      });

      assert.equal(db.getQueuePosition("cj_1"), 1);
      assert.equal(db.getQueuePosition("cj_2"), 2);

      const claimed1 = db.claimNextQueuedJob("w1", 90_000, t0 + 30);
      assert.equal(claimed1?.id, "cj_1");
      assert.equal(claimed1?.status, "running");
      assert.equal(claimed1?.attempt, 1);
      assert.equal(db.getQueuePosition("cj_1"), null);
      assert.equal(db.getQueuePosition("cj_2"), 1);

      const claimed2 = db.claimNextQueuedJob("w2", 90_000, t0 + 40);
      assert.equal(claimed2?.id, "cj_2");

      // Third claim sees empty queue
      assert.equal(db.claimNextQueuedJob("w1", 90_000, t0 + 50), null);
    } finally {
      cleanup();
    }
  });

  it("enforces per-user 1 concurrent, 3 daily (failed/cancelled excluded), and global queue limit", () => {
    const { db, cleanup } = createTestDb({ maxGlobalQueue: 3 });
    try {
      const t0 = 1_750_000_000_000;
      registerOnlineWorker(db, "w1", t0);

      // Enqueue 1st job for u1
      db.enqueueJob({
        id: "cj_u1_1",
        userSub: "u1",
        userDisplayName: "U1",
        resolution: "1080p",
        fps: 60,
        totalSteps: 5,
        snapshotPath: "/tmp/1.json",
        skinZipPath: null,
        outputFilename: "1.mp4",
        now: t0,
      });

      // Concurrent 2nd job for u1 rejected (409)
      assert.throws(
        () =>
          db.enqueueJob({
            id: "cj_u1_dup",
            userSub: "u1",
            userDisplayName: "U1",
            resolution: "1080p",
            fps: 60,
            totalSteps: 5,
            snapshotPath: "/tmp/dup.json",
            skinZipPath: null,
            outputFilename: "dup.mp4",
            now: t0 + 1,
          }),
        (err: unknown) => err instanceof CloudDbError && err.status === 409 && err.code === "CONCURRENT_LIMIT",
      );

      // Cancel cj_u1_1 -> should NOT count toward daily 3 limit!
      const cancelled = db.cancelUserJob("cj_u1_1", "u1", t0 + 2);
      assert.equal(cancelled.status, "cancelled");
      assert.equal(db.getUserQuota("u1", t0 + 2).dailyUsed, 0);

      // Complete 3 renders for u1 (failed 4th attempt doesn't count)
      for (let i = 1; i <= 3; i++) {
        const id = `cj_u1_ok_${i}`;
        db.enqueueJob({
          id,
          userSub: "u1",
          userDisplayName: "U1",
          resolution: "1080p",
          fps: 60,
          totalSteps: 5,
          snapshotPath: `/tmp/${id}.json`,
          skinZipPath: null,
          outputFilename: `${id}.mp4`,
          now: t0 + i * 10,
        });
        db.claimNextQueuedJob("w1", 90_000, t0 + i * 10 + 1);
        db.completeJob(
          id,
          "w1",
          { outputObjectKey: `exports/b50-video/${id}.mp4`, outputSizeBytes: 1024 },
          t0 + i * 10 + 2,
        );
      }

      assert.equal(db.getUserQuota("u1", t0 + 100).dailyRemaining, 0);

      // 4th render for u1 rejected (429 DAILY_LIMIT)
      assert.throws(
        () =>
          db.enqueueJob({
            id: "cj_u1_4",
            userSub: "u1",
            userDisplayName: "U1",
            resolution: "1080p",
            fps: 60,
            totalSteps: 5,
            snapshotPath: "/tmp/4.json",
            skinZipPath: null,
            outputFilename: "4.mp4",
            now: t0 + 100,
          }),
        (err: unknown) => err instanceof CloudDbError && err.status === 429 && err.code === "DAILY_LIMIT",
      );

      // Global queue cap (3)
      for (let i = 1; i <= 3; i++) {
        db.enqueueJob({
          id: `cj_q_${i}`,
          userSub: `other_${i}`,
          userDisplayName: `O${i}`,
          resolution: "1080p",
          fps: 60,
          totalSteps: 5,
          snapshotPath: `/tmp/q${i}.json`,
          skinZipPath: null,
          outputFilename: `q${i}.mp4`,
          now: t0 + 200 + i,
        });
      }
      assert.throws(
        () =>
          db.enqueueJob({
            id: "cj_q_overflow",
            userSub: "other_4",
            userDisplayName: "O4",
            resolution: "1080p",
            fps: 60,
            totalSteps: 5,
            snapshotPath: "/tmp/q4.json",
            skinZipPath: null,
            outputFilename: "q4.mp4",
            now: t0 + 210,
          }),
        (err: unknown) => err instanceof CloudDbError && err.status === 429 && err.code === "QUEUE_FULL",
      );
    } finally {
      cleanup();
    }
  });

  it("reaps expired leases: retries once on attempt 1, fails and refunds quota on attempt 2", () => {
    const { db, cleanup } = createTestDb();
    try {
      const t0 = 1_750_000_000_000;
      registerOnlineWorker(db, "w1", t0);

      db.enqueueJob({
        id: "cj_lease",
        userSub: "u_lease",
        userDisplayName: "LeaseUser",
        resolution: "1080p",
        fps: 60,
        totalSteps: 10,
        snapshotPath: "/tmp/lease.json",
        skinZipPath: null,
        outputFilename: "lease.mp4",
        now: t0,
      });

      // Attempt 1 claimed with 30s lease
      const c1 = db.claimNextQueuedJob("w1", 30_000, t0 + 1000);
      assert.equal(c1?.attempt, 1);

      // Progress reports cancelRequested=false until user cancels
      const p1 = db.updateJobProgress(
        "cj_lease",
        "w1",
        { phase: "clips", completedSteps: 3, totalSteps: 10, currentTask: "Song 3", leaseMs: 30_000 },
        t0 + 5_000,
      );
      assert.equal(p1.cancelRequested, false);
      assert.equal(p1.job.completed_steps, 3);

      // Lease expires -> re-queued!
      const reaped1 = db.reapExpiredLeases(t0 + 40_000);
      assert.equal(reaped1.length, 1);
      assert.equal(reaped1[0].status, "queued");
      assert.equal(reaped1[0].worker_id, null);

      // Attempt 2 claimed
      const c2 = db.claimNextQueuedJob("w1", 30_000, t0 + 41_000);
      assert.equal(c2?.attempt, 2);

      // Lease expires again -> failed & daily quota refunded!
      const reaped2 = db.reapExpiredLeases(t0 + 80_000);
      assert.equal(reaped2.length, 1);
      assert.equal(reaped2[0].status, "failed");
      assert.equal(db.getUserQuota("u_lease", t0 + 80_000).dailyUsed, 0);
    } finally {
      cleanup();
    }
  });

  it("enforces 3 downloads per video and daily/monthly global egress soft cap (429)", () => {
    const { db, cleanup } = createTestDb({
      maxDownloadsPerVideo: 3,
      dailyEgressCapBytes: 500 * 1024 * 1024, // 500 MB cap for test
      monthlyEgressCapBytes: 1000 * 1024 * 1024,
    });
    try {
      const t0 = 1_750_000_000_000;
      registerOnlineWorker(db, "w1", t0);

      // Job 1: 100 MB video -> 3 downloads succeed (300 MB total), 4th fails DOWNLOAD_LIMIT
      db.enqueueJob({
        id: "cj_dl_1",
        userSub: "u_dl",
        userDisplayName: "DL",
        resolution: "1080p",
        fps: 60,
        totalSteps: 2,
        snapshotPath: "/tmp/dl1.json",
        skinZipPath: null,
        outputFilename: "dl1.mp4",
        now: t0,
      });
      db.claimNextQueuedJob("w1", 60_000, t0 + 1);
      db.completeJob(
        "cj_dl_1",
        "w1",
        {
          outputObjectKey: "exports/b50-video/cj_dl_1.mp4",
          outputSizeBytes: 100 * 1024 * 1024,
        },
        t0 + 2,
      );

      for (let i = 1; i <= 3; i++) {
        const g = db.consumeDownloadGrant("cj_dl_1", "u_dl", "1.2.3.4", t0 + 10 + i);
        assert.equal(g.remainingDownloads, 3 - i);
      }
      assert.throws(
        () => db.consumeDownloadGrant("cj_dl_1", "u_dl", "1.2.3.4", t0 + 20),
        (err: unknown) => err instanceof CloudDbError && err.status === 429 && err.code === "DOWNLOAD_LIMIT",
      );

      // Job 2: 250 MB video -> daily usage is 300 MB, +250 MB = 550 MB > 500 MB cap -> 429 DAILY_EGRESS_CAP!
      db.enqueueJob({
        id: "cj_dl_2",
        userSub: "u_dl_2",
        userDisplayName: "DL2",
        resolution: "1080p",
        fps: 60,
        totalSteps: 2,
        snapshotPath: "/tmp/dl2.json",
        skinZipPath: null,
        outputFilename: "dl2.mp4",
        now: t0 + 30,
      });
      db.claimNextQueuedJob("w1", 60_000, t0 + 31);
      db.completeJob(
        "cj_dl_2",
        "w1",
        {
          outputObjectKey: "exports/b50-video/cj_dl_2.mp4",
          outputSizeBytes: 250 * 1024 * 1024,
        },
        t0 + 32,
      );

      assert.throws(
        () => db.consumeDownloadGrant("cj_dl_2", "u_dl_2", "5.6.7.8", t0 + 40),
        (err: unknown) => err instanceof CloudDbError && err.status === 429 && err.code === "DAILY_EGRESS_CAP",
      );
    } finally {
      cleanup();
    }
  });

  it("computes exact EdgeScript IP-bound MD5 and Type-A aliauth signatures", () => {
    const nowMs = 1_750_000_000_000;
    const signed = signEdgeDownloadUrl({
      baseUrl: "https://export-cdn.maiscorehub.bakapiano.com/",
      objectKey: "exports/b50-video/cj_abc.mp4",
      clientIp: "175.178.13.169",
      edgeSecret: "secret_edge_hex",
      aliauthKey: "secret_aliauth_key",
      ttlSeconds: 600,
      aliauthDeltaSeconds: 300,
      nowMs,
      randHex: "0123456789abcdef",
    });

    const parsed = new URL(signed.url);
    assert.equal(parsed.pathname, "/exports/b50-video/cj_abc.mp4");
    const expectedExp = 1_750_000_000 + 600;
    assert.equal(parsed.searchParams.get("exp"), String(expectedExp));

    const expectedSig = crypto
      .createHash("md5")
      .update(`/exports/b50-video/cj_abc.mp4-${expectedExp}-175.178.13.169-secret_edge_hex`)
      .digest("hex");
    assert.equal(parsed.searchParams.get("sig"), expectedSig);

    const expectedTs = expectedExp - 300;
    const expectedAuthHash = crypto
      .createHash("md5")
      .update(`/exports/b50-video/cj_abc.mp4-${expectedTs}-0123456789abcdef-0-secret_aliauth_key`)
      .digest("hex");
    assert.equal(
      parsed.searchParams.get("auth_key"),
      `${expectedTs}-0123456789abcdef-0-${expectedAuthHash}`,
    );

    assert.throws(() =>
      signEdgeDownloadUrl({
        baseUrl: "https://export-cdn.maiscorehub.bakapiano.com",
        objectKey: "exports/main-site-image.jpg",
        clientIp: "1.2.3.4",
        edgeSecret: "secret",
      }),
    );
  });
});
