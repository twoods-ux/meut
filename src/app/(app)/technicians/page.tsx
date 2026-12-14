import { prisma } from "@/lib/prisma";
import { PageHeader, StatusBadge } from "@/components/ui";
import {
  createTechnician,
  createCustomerUserAction,
  updateCustomerFacilitiesAction,
  updateUserAccessAction,
} from "@/lib/actions";
import { FacilityCheckboxList } from "@/components/facility-checkbox-list";
import { formatFacilityList } from "@/lib/customer-facilities";
import {
  mayAddCustomerPortalUsers,
  roleCanHoldPortalUserFlag,
} from "@/lib/staff-permissions";
import { getLicenseState } from "@/lib/license-server";
import { SEAT_UPGRADE_MESSAGE } from "@/lib/license";
import Link from "next/link";
import { requireStaffSession } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function TechniciansPage({
  searchParams,
}: {
  searchParams: { error?: string; created?: string; updated?: string };
}) {
  const { organizationId, role: viewerRole, userId: viewerId } =
    await requireStaffSession();
  const isSupervisor = viewerRole === "SUPERVISOR";
  const [users, hospitals, license] = await Promise.all([
    prisma.user.findMany({
      where: { organizationId },
      include: {
        hospital: true,
        facilities: {
          include: {
            hospital: { select: { id: true, name: true, hospId: true } },
          },
        },
      },
      orderBy: { name: "asc" },
    }),
    prisma.hospital.findMany({
      where: { organizationId },
      orderBy: { name: "asc" },
    }),
    getLicenseState(organizationId),
  ]);

  const viewer = users.find((user) => user.id === viewerId);
  const allowPortalUsers = mayAddCustomerPortalUsers({
    role: viewer?.role,
    canAddPortalUsers: viewer?.canAddPortalUsers,
  });

  const errorMessage = searchParams.error?.trim() || "";
  const createdCustomer = searchParams.created === "customer";
  const updatedUser = searchParams.updated?.trim() || "";

  async function addTech(formData: FormData) {
    "use server";
    await createTechnician(formData);
  }

  return (
    <div>
      <PageHeader
        title="Technicians / Users"
        subtitle="Staff accounts and customer portal users (facility contacts)"
        actions={
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600">
            Plan:{" "}
            <span className="font-semibold text-[#4070D0]">
              {license.definition.name}
            </span>
            <span className="mx-2 text-slate-300">·</span>
            Seats:{" "}
            <span className="font-semibold text-slate-900">{license.seatUsage}</span>
          </div>
        }
      />

      {errorMessage ? (
        <div
          role="alert"
          className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <p className="font-medium">Could not save that change</p>
          <p className="mt-1">{errorMessage}</p>
        </div>
      ) : null}
      {updatedUser ? (
        <div
          role="status"
          className="mb-6 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <p className="font-medium">Saved changes for {updatedUser}</p>
        </div>
      ) : null}
      {createdCustomer ? (
        <div
          role="status"
          className="mb-6 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <p className="font-medium">Customer portal user created</p>
          <p className="mt-1">
            They can sign in at{" "}
            <Link href="/login" className="font-semibold underline">
              /login
            </Link>{" "}
            with the username and password you set.
          </p>
        </div>
      ) : null}

      <form action={addTech} className="card mb-8 space-y-3">
        <h2 className="font-semibold">Add Technician</h2>
        {!license.canAddUser && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <p className="font-medium">{SEAT_UPGRADE_MESSAGE}</p>
            <p className="mt-1 text-amber-800/80">
              You are using {license.seatUsage} active seats on the{" "}
              {license.definition.name} plan.{" "}
              <Link href="/settings" className="font-semibold underline">
                View plans / upgrade
              </Link>
            </p>
          </div>
        )}
        <fieldset
          disabled={!license.canAddUser}
          className="grid gap-3 disabled:opacity-60 md:grid-cols-3"
        >
          <div>
            <label className="label">Username *</label>
            <input className="input" name="username" required />
          </div>
          <div>
            <label className="label">Full Name *</label>
            <input className="input" name="name" required />
          </div>
          <div>
            <label className="label">TechID</label>
            <input className="input" name="techId" placeholder="e.g. JT" />
          </div>
          <div>
            <label className="label">Initials</label>
            <input className="input" name="initials" />
          </div>
          <div>
            <label className="label">Role</label>
            <select className="input" name="role" defaultValue="TECH">
              <option value="TECH">Tech</option>
              <option value="SUPERVISOR">Supervisor</option>
            </select>
          </div>
          <div>
            <label className="label">Password</label>
            <input
              className="input"
              name="password"
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              placeholder="10+ characters"
            />
          </div>
          <div>
            <label className="label">Job Title</label>
            <input className="input" name="jobTitle" />
          </div>
          <div className="flex items-end">
            <button type="submit" className="btn-primary">
              Save
            </button>
          </div>
        </fieldset>
      </form>

      {allowPortalUsers ? (
      <form action={createCustomerUserAction} className="card mb-8 space-y-3">
        <h2 className="font-semibold">Add Customer Portal User</h2>
        <p className="text-sm text-slate-500">
          Creates a portal login for a facility contact. They can view inventory,
          work orders, and completed reports for every facility you check, and
          request CM work orders. Counts toward seat limit. Supervisors, or a
          staff user allowed to add portal users.
        </p>
        {!license.canAddUser && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <p className="font-medium">{SEAT_UPGRADE_MESSAGE}</p>
            <Link href="/settings" className="font-semibold underline">
              View plans / upgrade
            </Link>
          </div>
        )}
        <fieldset
          disabled={!license.canAddUser || hospitals.length === 0}
          className="grid gap-3 disabled:opacity-60 md:grid-cols-3"
        >
          <div>
            <label className="label">Username *</label>
            <input
              className="input"
              name="username"
              required
              minLength={2}
              maxLength={64}
              pattern="[A-Za-z0-9._\-]+"
              title="Letters, numbers, period, underscore, or hyphen"
              autoComplete="off"
            />
          </div>
          <div>
            <label className="label">Full Name *</label>
            <input className="input" name="name" required />
          </div>
          <div className="md:col-span-3">
            <p className="label">Facilities *</p>
            <FacilityCheckboxList
              hospitals={hospitals.map((hospital) => ({
                id: hospital.id,
                name: hospital.name,
                hospId: hospital.hospId,
              }))}
            />
          </div>
          <div>
            <label className="label">Password *</label>
            <input
              className="input"
              name="password"
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              placeholder="10+ characters"
            />
          </div>
          <div>
            <label className="label">Job Title</label>
            <input
              className="input"
              name="jobTitle"
              placeholder="Facility Contact"
            />
          </div>
          <div>
            <label className="label">Email</label>
            <input className="input" name="email" type="email" />
          </div>
          <div className="flex items-end">
            <button type="submit" className="btn-primary">
              Create customer user
            </button>
          </div>
        </fieldset>
        {hospitals.length === 0 && (
          <p className="text-sm text-amber-700">
            Add a facility first before creating customer users.
          </p>
        )}
      </form>
      ) : null}

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Username</th>
              <th>TechID</th>
              <th>Role</th>
              <th>Facilities</th>
              <th>Title</th>
              <th>Active</th>
              {isSupervisor ? <th>Access</th> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="font-medium">{u.name}</td>
                <td>{u.username}</td>
                <td>{u.techId || "—"}</td>
                <td>
                  <StatusBadge status={u.role} />
                </td>
                <td>
                  {u.role === "CUSTOMER" ? (
                    <CustomerFacilitiesCell
                      user={u}
                      hospitals={hospitals.map((hospital) => ({
                        id: hospital.id,
                        name: hospital.name,
                        hospId: hospital.hospId,
                      }))}
                      canEdit={isSupervisor}
                    />
                  ) : (
                    "—"
                  )}
                </td>
                <td>{u.jobTitle || "—"}</td>
                <td>{u.active ? "Yes" : "No"}</td>
                {isSupervisor ? (
                  <td>
                    <form
                      action={updateUserAccessAction}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <input type="hidden" name="id" value={u.id} />
                      <label className="flex items-center gap-1 text-xs text-slate-600">
                        <input
                          type="checkbox"
                          name="active"
                          defaultChecked={u.active}
                          disabled={u.id === viewerId}
                        />
                        Active
                      </label>
                      {u.id === viewerId ? (
                        <input type="hidden" name="active" value="true" />
                      ) : null}
                      {roleCanHoldPortalUserFlag(u.role) ? (
                        <>
                          <input type="hidden" name="portalFlagIncluded" value="1" />
                          <label
                            className="flex items-center gap-1 text-xs text-slate-600"
                            title="Lets this staff user add customer portal users. No other supervisor access."
                          >
                            <input
                              type="checkbox"
                              name="canAddPortalUsers"
                              defaultChecked={u.canAddPortalUsers}
                            />
                            Add portal users
                          </label>
                        </>
                      ) : null}
                      <input
                        className="input !w-44 !py-1 text-xs"
                        name="password"
                        type="password"
                        minLength={10}
                        autoComplete="new-password"
                        placeholder="New password (optional)"
                      />
                      <button type="submit" className="btn-secondary !py-1 text-xs">
                        Save
                      </button>
                    </form>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function customerFacilityNames(user: {
  hospital: { name: string } | null;
  facilities: { hospital: { name: string } | null }[];
}): string[] {
  const fromLinks = user.facilities
    .map((link) => link.hospital?.name || "")
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  if (fromLinks.length > 0) return fromLinks;
  return user.hospital?.name ? [user.hospital.name] : [];
}

function CustomerFacilitiesCell({
  user,
  hospitals,
  canEdit,
}: {
  user: {
    id: string;
    hospitalId: string | null;
    hospital: { name: string } | null;
    facilities: { hospitalId: string; hospital: { name: string } | null }[];
  };
  hospitals: { id: string; name: string; hospId: string }[];
  canEdit: boolean;
}) {
  const names = customerFacilityNames(user);
  const selectedIds =
    user.facilities.length > 0
      ? user.facilities.map((link) => link.hospitalId)
      : user.hospitalId
        ? [user.hospitalId]
        : [];
  return (
    <div className="min-w-[12rem]">
      <span title={names.join(", ")}>{formatFacilityList(names)}</span>
      {canEdit ? (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs font-semibold text-brand-700">
            Edit facilities
          </summary>
          <form action={updateCustomerFacilitiesAction} className="mt-2 space-y-2">
            <input type="hidden" name="id" value={user.id} />
            <FacilityCheckboxList hospitals={hospitals} selectedIds={selectedIds} />
            <button type="submit" className="btn-secondary !py-1 text-xs">
              Save facilities
            </button>
          </form>
        </details>
      ) : null}
    </div>
  );
}
