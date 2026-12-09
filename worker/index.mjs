const MINUTE_MS = 60_000;
const SHANGHAI_OFFSET_MS = 8 * 60 * MINUTE_MS;
const WINDOWS = [
  { slot: "morning", start: 8 * 60, end: 8 * 60 + 20 },
  { slot: "evening", start: 19 * 60 + 30, end: 20 * 60 + 30 },
];

function fnv1a(text) {
  let hash = 2166136261;
  for (const character of text) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
  }
  return hash;
}

export function scheduledPlan(scheduledTime) {
  const shanghai = new Date(scheduledTime + SHANGHAI_OFFSET_MS);
  const weekday = shanghai.getUTCDay();
  if (weekday === 0 || weekday === 6) return null;

  const planDate = shanghai.toISOString().slice(0, 10);
  const minute = shanghai.getUTCHours() * 60 + shanghai.getUTCMinutes();
  const window = WINDOWS.find(({ start, end }) => start <= minute && minute < end);
  if (!window) return null;

  const { slot, start, end } = window;
  const plannedMinute = start + fnv1a(`${planDate}-${slot}`) % (end - start - 3);
  if (minute !== plannedMinute) return null;

  const midnight = Date.parse(`${planDate}T00:00:00+08:00`);
  return {
    slot,
    planDate,
    plannedAt: midnight + plannedMinute * MINUTE_MS,
    endAt: midnight + end * MINUTE_MS,
    title: `Cloudflare check-in ${planDate} ${slot}`,
  };
}

export default {
  async scheduled(controller, env) {
    if (env.SCHEDULER_ENABLED !== "true") return;
    const plan = scheduledPlan(controller.scheduledTime);
    if (!plan) return;
    if (Date.now() >= plan.endAt) {
      console.warn("MISSED: scheduled window expired");
      return;
    }

    const repository = env.GITHUB_REPOSITORY || "";
    if (!/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(repository) ||
        !env.GITHUB_TOKEN) {
      throw new Error("Configure GITHUB_REPOSITORY and GITHUB_TOKEN");
    }

    const workflow = `https://api.github.com/repos/${repository}/actions/workflows/checkin.yml`;
    const headers = {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      "User-Agent": "auto-checkin-scheduler",
      "X-GitHub-Api-Version": "2026-03-10",
    };
    const filters = new URLSearchParams({
      branch: "main",
      event: "workflow_dispatch",
      created: `>=${new Date(plan.plannedAt - MINUTE_MS).toISOString()}`,
      per_page: "100",
    });
    const runs = await fetch(`${workflow}/runs?${filters}`, {
      headers,
      redirect: "manual",
    });
    if (!runs.ok) throw new Error(`GitHub run lookup failed (HTTP ${runs.status})`);
    const { total_count: count, workflow_runs: items } = await runs.json();
    if (items.some(({ display_title }) => display_title === plan.title)) {
      console.log(`SKIPPED: run already exists for ${plan.planDate} ${plan.slot}`);
      return;
    }
    if (count > items.length) throw new Error("GitHub run lookup was incomplete");

    const dispatchedAt = Date.now();
    if (dispatchedAt >= plan.endAt) {
      console.warn("MISSED: scheduled window expired before dispatch");
      return;
    }
    const response = await fetch(`${workflow}/dispatches`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      redirect: "manual",
      body: JSON.stringify({
        ref: "main",
        inputs: {
          source: "cloudflare",
          slot: plan.slot,
          plan_date: plan.planDate,
          planned_at: new Date(plan.plannedAt).toISOString(),
          dispatched_at: new Date(dispatchedAt).toISOString(),
        },
      }),
    });
    if (![200, 204].includes(response.status)) {
      throw new Error(`GitHub dispatch failed (HTTP ${response.status})`);
    }
    console.log(`SUCCESS: GitHub accepted ${plan.planDate} ${plan.slot} (HTTP ${response.status})`);
  },
};
