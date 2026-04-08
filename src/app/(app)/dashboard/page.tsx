import { requireAuth } from "@/lib/auth";
import { daysUntil } from "@/lib/slab";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export default async function DashboardPage() {
  await requireAuth(["owner", "office", "dispatch"]);
  const today = new Date().toISOString().slice(0, 10);
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  const defaultFrom = startOfMonth.toISOString().slice(0, 10);

  const supabase = await createServerSupabaseClient();
  const [{ data: slabs }, { data: dispatches }, { data: temples }, { data: vendors }] = await Promise.all([
    supabase.from("slabs").select("id, temple_name, group_name, status, assigned_vendor_name, needed_by, priority"),
    supabase.from("dispatch_records").select("id, slab_id"),
    supabase.from("temples").select("id, name"),
    supabase.from("vendors").select("id, name")
  ]);

  const slabList = slabs ?? [];
  const statusCounts = slabList.reduce<Record<string, number>>((acc, slab) => {
    acc[slab.status] = (acc[slab.status] || 0) + 1;
    return acc;
  }, {});

  const templeCounts = slabList.reduce<Record<string, number>>((acc, slab) => {
    acc[slab.temple_name] = (acc[slab.temple_name] || 0) + 1;
    return acc;
  }, {});

  const vendorSummary = slabList.reduce<Record<string, { pending: number; active: number; ready: number; done: number; overdue: number }>>((acc, slab) => {
    const key = slab.assigned_vendor_name || "Unassigned";
    if (!acc[key]) acc[key] = { pending: 0, active: 0, ready: 0, done: 0, overdue: 0 };
    if (slab.status === "assigned") acc[key].pending += 1;
    if (slab.status === "in_progress" || slab.status === "denied_rework") acc[key].active += 1;
    if (slab.status === "approved_ready_to_ship") acc[key].ready += 1;
    if (slab.status === "dispatched") acc[key].done += 1;
    const due = daysUntil(slab.needed_by);
    if (due !== null && due < 0 && slab.status !== "dispatched") acc[key].overdue += 1;
    return acc;
  }, {});

  const topVendor = Object.entries(vendorSummary)
    .sort((a, b) => (b[1].done + b[1].active) - (a[1].done + a[1].active))[0];
  const topTemple = Object.entries(templeCounts).sort((a, b) => b[1] - a[1])[0];
  const topGroup = Object.entries(
    slabList.reduce<Record<string, number>>((acc, slab) => {
      if (!slab.group_name) return acc;
      acc[slab.group_name] = (acc[slab.group_name] || 0) + 1;
      return acc;
    }, {})
  ).sort((a, b) => b[1] - a[1])[0];

  return (
    <>
      <section className="page-card dashboard-hero">
        <div className="dashboard-hero-copy">
          <div className="dashboard-chip">Owner Command Center</div>
          <h1>Slab to Carving Dashboard</h1>
          <p className="muted">Monitor intake, approval, vendor load, and dispatch readiness from one place.</p>
          <form action="/dashboard/export" className="dashboard-export-form">
            <label className="stack">
              <span>From</span>
              <input defaultValue={defaultFrom} name="from" type="date" />
            </label>
            <label className="stack">
              <span>To</span>
              <input defaultValue={today} name="to" type="date" />
            </label>
            <div className="record-actions" style={{ alignItems: "end" }}>
              <button className="primary-button" type="submit">
                Export to Excel
              </button>
            </div>
          </form>
        </div>

        <div className="dashboard-spotlight">
          <span className="muted">Most loaded vendor</span>
          <strong>{topVendor?.[0] || "No vendor load yet"}</strong>
          <p className="muted">
            {topVendor
              ? `${topVendor[1].pending} assigned · ${topVendor[1].active} active · ${topVendor[1].done} dispatched`
              : "Assign slabs to start vendor tracking."}
          </p>
        </div>
      </section>

      <section className="metrics-grid dashboard-metrics">
        <div className="metric-card dashboard-metric-strong">
          <span>Total slabs</span>
          <strong>{slabList.length}</strong>
        </div>
        <div className="metric-card">
          <span>Pending approvals</span>
          <strong>{statusCounts.completed_pending_approval || 0}</strong>
        </div>
        <div className="metric-card">
          <span>Ready to ship</span>
          <strong>{statusCounts.approved_ready_to_ship || 0}</strong>
        </div>
        <div className="metric-card">
          <span>Dispatch logs</span>
          <strong>{dispatches?.length ?? 0}</strong>
        </div>
      </section>

      <section className="two-col dashboard-grid">
        <div className="page-card dashboard-panel">
          <div className="section-heading">
            <h2 style={{ margin: 0 }}>Status Pipeline</h2>
            <p className="muted">See where slabs are stuck in the lifecycle.</p>
          </div>
          <div className="pipeline-grid">
            {Object.entries(statusCounts).map(([status, count]) => (
              <div className="pipeline-card" key={status}>
                <span>{status.replaceAll("_", " ")}</span>
                <strong>{count}</strong>
              </div>
            ))}
          </div>
        </div>

        <div className="page-card dashboard-panel">
          <div className="section-heading">
            <h2 style={{ margin: 0 }}>Temple Workload</h2>
            <p className="muted">Temple-wise slab volume at a glance.</p>
          </div>
          <div className="bar-stack">
            {Object.entries(templeCounts).map(([templeName, count]) => {
              const max = Math.max(...Object.values(templeCounts), 1);
              return (
                <div className="bar-row" key={templeName}>
                  <div className="bar-row-head">
                    <strong>{templeName}</strong>
                    <span>{count}</span>
                  </div>
                  <div className="bar-track">
                    <div className="bar-fill" style={{ width: `${(count / max) * 100}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="two-col dashboard-grid" style={{ marginTop: 16 }}>
        <div className="page-card dashboard-panel">
          <div className="section-heading">
            <h2 style={{ margin: 0 }}>Vendor Performance</h2>
            <p className="muted">Pending, active, ready-to-ship, and overdue load.</p>
          </div>
          <div className="vendor-report-list">
            {Object.entries(vendorSummary).map(([vendorName, summary]) => (
              <div className="vendor-report-row" key={vendorName}>
                <div>
                  <strong>{vendorName}</strong>
                  <p className="muted">{summary.pending} pending · {summary.active} active · {summary.ready} ready · {summary.done} done</p>
                </div>
                <div className="vendor-badges">
                  <span className="role-pill summary-pill pending-pill">P {summary.pending}</span>
                  <span className="role-pill summary-pill active-pill">A {summary.active}</span>
                  <span className="role-pill summary-pill done-pill">R {summary.ready}</span>
                  {summary.overdue ? <span className="role-pill overdue-pill">Overdue {summary.overdue}</span> : null}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="page-card dashboard-panel">
          <div className="section-heading">
            <h2 style={{ margin: 0 }}>Operational Highlights</h2>
            <p className="muted">Quick reads for management.</p>
          </div>
          <div className="records-stack">
            <article className="record-card">
              <strong>Temple with most slabs</strong>
              <p className="muted">{topTemple ? `${topTemple[0]} · ${topTemple[1]} slabs` : "No temple data yet."}</p>
            </article>
            <article className="record-card">
              <strong>Most repeated group</strong>
              <p className="muted">{topGroup ? `${topGroup[0]} · ${topGroup[1]} linked slabs` : "No manual groups created yet."}</p>
            </article>
            <article className="record-card">
              <strong>Masters</strong>
              <p className="muted">{temples?.length ?? 0} temples configured · {vendors?.length ?? 0} vendors configured</p>
            </article>
          </div>
        </div>
      </section>
    </>
  );
}
