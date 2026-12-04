/**
 * Supervisor-only Settings card. Uses a plain GET link so the browser can
 * stream a large zip to disk instead of buffering it in memory.
 */
export function OrgBackupCard() {
  return (
    <div className="card">
      <h2 className="font-semibold text-slate-900">Download backup</h2>
      <p className="mt-1 text-sm text-slate-500">
        Download a full copy of this organization&apos;s data as a timestamped
        zip — JSON and CSV for each table, plus a manifest of row counts.
        Facilities, departments, equipment, work orders, vendors, users
        (without password hashes), and other organization records are included.
        Secrets are never exported. Large inventories may take a few minutes.
      </p>
      <div className="mt-4">
        <a href="/api/org/backup" className="btn-primary">
          Download backup
        </a>
      </div>
    </div>
  );
}
