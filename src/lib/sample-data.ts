import { Prisma, PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import {
  SAMPLE_LABEL,
  SAMPLE_PORTAL_PASSWORD,
  idsNotReferenced,
  samplePortalEmail,
  samplePortalUsername,
  sampleScope,
} from "./sample-data-plan";

type Db = Prisma.TransactionClient | PrismaClient;

const SAMPLE_NOTE =
  "SAMPLE DATA — fictional records for the free trial. Safe to remove with Clear sample data in Settings.";

const FACILITIES = [
  {
    hospId: "SRIV",
    name: `${SAMPLE_LABEL} Riverside General`,
    city: "Springfield",
    state: "IL",
    departments: [
      { costCtr: "ICU", name: `${SAMPLE_LABEL} Intensive Care` },
      { costCtr: "OR", name: `${SAMPLE_LABEL} Surgery` },
    ],
  },
  {
    hospId: "SLAKE",
    name: `${SAMPLE_LABEL} Lakeside Clinic`,
    city: "Madison",
    state: "WI",
    departments: [{ costCtr: "CLIN", name: `${SAMPLE_LABEL} Outpatient Clinic` }],
  },
  {
    hospId: "SNORTH",
    name: `${SAMPLE_LABEL} North Campus Surgery`,
    city: "Peoria",
    state: "IL",
    departments: [{ costCtr: "OR", name: `${SAMPLE_LABEL} Operating Room` }],
  },
] as const;

const DEVICES: Array<{
  manufacturer: string;
  model: string;
  description: string;
  schedule: "M" | "Q" | "S" | "A";
  location: string;
}> = [
  { manufacturer: "Philips", model: "IntelliVue MX40", description: "Patient monitor", schedule: "Q", location: "Bed 12" },
  { manufacturer: "GE Healthcare", model: "Aisys CS2", description: "Anesthesia machine", schedule: "A", location: "OR 2" },
  { manufacturer: "Zoll", model: "R Series", description: "Defibrillator", schedule: "S", location: "Trauma 1" },
  { manufacturer: "Baxter", model: "Sigma Spectrum", description: "Infusion pump", schedule: "A", location: "Bay 4" },
  { manufacturer: "Mindray", model: "BeneVision N17", description: "Vital signs monitor", schedule: "Q", location: "Room 3" },
  { manufacturer: "Draeger", model: "Evita V500", description: "Ventilator", schedule: "S", location: "ICU 8" },
  { manufacturer: "Stryker", model: "SmartPump", description: "Tourniquet system", schedule: "A", location: "OR 1" },
  { manufacturer: "Welch Allyn", model: "Connex 6700", description: "Spot vital signs", schedule: "M", location: "Triage" },
  { manufacturer: "Medtronic", model: "Puritan Bennett 980", description: "Ventilator", schedule: "Q", location: "ICU 2" },
  { manufacturer: "Hillrom", model: "Centrella", description: "Smart bed", schedule: "A", location: "Room 110" },
  { manufacturer: "Steris", model: "Amsco 400", description: "Steam sterilizer", schedule: "S", location: "SPD" },
  { manufacturer: "Olympus", model: "EVIS X1", description: "Endoscopy processor", schedule: "Q", location: "GI 1" },
  { manufacturer: "Siemens", model: "RAPIDPoint 500", description: "Blood gas analyzer", schedule: "M", location: "Lab" },
  { manufacturer: "Abbott", model: "i-STAT 1", description: "Handheld analyzer", schedule: "Q", location: "ED bay" },
  { manufacturer: "B. Braun", model: "Infusomat Space", description: "Infusion pump", schedule: "A", location: "Med surg" },
  { manufacturer: "Hamilton", model: "C6", description: "ICU ventilator", schedule: "S", location: "ICU 5" },
  { manufacturer: "Fujifilm", model: "Sonosite PX", description: "Ultrasound", schedule: "A", location: "Imaging" },
  { manufacturer: "Getinge", model: "Flow-i", description: "Anesthesia workstation", schedule: "Q", location: "OR 4" },
  { manufacturer: "Nihon Kohden", model: "Life Scope G5", description: "Patient monitor", schedule: "M", location: "PACU" },
  { manufacturer: "Cardinal Health", model: "Alaris 8015", description: "Infusion pump", schedule: "A", location: "Room 22" },
];

export type SampleClearCounts = {
  workOrders: number;
  equipment: number;
  users: number;
  departments: number;
  hospitals: number;
  equipmentKept: number;
  hospitalsKept: number;
};

async function nextSampleWo(db: Db, organizationId: string): Promise<number> {
  const counterId = `wo:${organizationId}`;
  const existing = await db.counter.findUnique({ where: { id: counterId } });
  if (!existing) {
    await db.counter.create({ data: { id: counterId, value: 1001 } });
    return 1001;
  }
  const updated = await db.counter.update({
    where: { id: counterId },
    data: { value: { increment: 1 } },
  });
  return updated.value;
}

/**
 * Seeds clearly labeled fictional facilities, equipment, PM and CM work orders,
 * and one customer portal user. Every seeded row has isSample = true.
 * The supervisor account is not sample data and is never removed by clear.
 */
export async function seedSampleData(
  db: Db,
  opts: { organizationId: string; slug: string; supervisorUserId: string }
): Promise<{ portalUsername: string; equipment: number; workOrders: number }> {
  const { organizationId, slug, supervisorUserId } = opts;
  const facilities: Array<{
    id: string;
    hospId: string;
    departmentId: string;
    costCtr: string;
  }> = [];

  for (const facility of FACILITIES) {
    const hospital = await db.hospital.create({
      data: {
        organizationId,
        hospId: facility.hospId,
        name: facility.name,
        city: facility.city,
        state: facility.state,
        phone: "555-0100",
        contact: `${SAMPLE_LABEL} Facility contact`,
        comments: SAMPLE_NOTE,
        beds: 24,
        isSample: true,
      },
    });
    let primary: { id: string; costCtr: string } | null = null;
    for (const dept of facility.departments) {
      const created = await db.department.create({
        data: {
          organizationId,
          hospitalId: hospital.id,
          hospId: facility.hospId,
          costCtr: dept.costCtr,
          name: dept.name,
          phone: "555-0101",
          isSample: true,
        },
      });
      if (!primary) primary = { id: created.id, costCtr: created.costCtr };
    }
    if (!primary) throw new Error("Sample facility is missing a department");
    facilities.push({
      id: hospital.id,
      hospId: facility.hospId,
      departmentId: primary.id,
      costCtr: primary.costCtr,
    });
  }

  const equipmentIds: string[] = [];
  for (let i = 0; i < DEVICES.length; i += 1) {
    const device = DEVICES[i];
    const facility = facilities[i % facilities.length];
    const controlNum = `SAMPLE-${String(i + 1).padStart(3, "0")}`;
    const row = await db.equipment.create({
      data: {
        organizationId,
        controlNum,
        hospId: facility.hospId,
        costCtr: facility.costCtr,
        serial: `SAMPLE-SN-${String(i + 1).padStart(3, "0")}`,
        manufacturer: device.manufacturer,
        model: device.model,
        description: `${SAMPLE_LABEL} ${device.description}`,
        location: device.location,
        hospitalId: facility.id,
        departmentId: facility.departmentId,
        status: "ACTIVE",
        onPm: true,
        pmSchedule1: device.schedule,
        comments: SAMPLE_NOTE,
        isSample: true,
      },
    });
    equipmentIds.push(row.id);
  }

  const now = new Date();
  const opened = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);
  const pmMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

  const workPlans: Array<{
    index: number;
    type: "PM" | "CM";
    status: "OPEN" | "CLOSED";
  }> = [
    { index: 0, type: "PM", status: "OPEN" },
    { index: 1, type: "PM", status: "OPEN" },
    { index: 2, type: "PM", status: "OPEN" },
    { index: 3, type: "PM", status: "OPEN" },
    { index: 4, type: "PM", status: "CLOSED" },
    { index: 5, type: "PM", status: "CLOSED" },
    { index: 6, type: "CM", status: "OPEN" },
    { index: 7, type: "CM", status: "OPEN" },
    { index: 8, type: "CM", status: "OPEN" },
    { index: 9, type: "CM", status: "CLOSED" },
  ];

  for (const plan of workPlans) {
    const equipment = await db.equipment.findFirst({
      where: { id: equipmentIds[plan.index], organizationId, isSample: true },
    });
    if (!equipment) continue;
    const woNumber = await nextSampleWo(db, organizationId);
    const closed = plan.status === "CLOSED";
    await db.workOrder.create({
      data: {
        organizationId,
        woNumber,
        type: plan.type,
        status: plan.status,
        pmResult: plan.type === "PM" && closed ? "PASS" : null,
        equipmentId: equipment.id,
        controlNum: equipment.controlNum,
        hospId: equipment.hospId,
        costCtr: equipment.costCtr,
        workRequested:
          plan.type === "PM"
            ? `${SAMPLE_LABEL} Scheduled preventive maintenance`
            : `${SAMPLE_LABEL} Device will not power on`,
        workPerformed: closed ? `${SAMPLE_LABEL} Fictional completion note` : null,
        comments: SAMPLE_NOTE,
        priority: "ROUTINE",
        pmMonth: plan.type === "PM" ? pmMonth : null,
        pmYear: plan.type === "PM" ? now.getUTCFullYear() : null,
        pmSchedule1: plan.type === "PM" ? equipment.pmSchedule1 : null,
        dateOpened: opened,
        dateClosed: closed ? now : null,
        openedById: supervisorUserId,
        closedById: closed ? supervisorUserId : null,
        laborHours: closed ? 0.5 : null,
        isSample: true,
      },
    });
  }

  const portalHospital = facilities[0];
  const portalUser = await db.user.create({
    data: {
      organizationId,
      username: samplePortalUsername(slug),
      name: `${SAMPLE_LABEL} Portal User`,
      email: samplePortalEmail(slug),
      passwordHash: await bcrypt.hash(SAMPLE_PORTAL_PASSWORD, 10),
      role: "CUSTOMER",
      hospitalId: portalHospital.id,
      jobTitle: "Sample facility contact",
      active: true,
      isSample: true,
    },
  });
  await db.userFacility.create({
    data: {
      organizationId,
      userId: portalUser.id,
      hospitalId: portalHospital.id,
    },
  });

  return {
    portalUsername: samplePortalUsername(slug),
    equipment: equipmentIds.length,
    workOrders: workPlans.length,
  };
}

export async function clearSampleData(
  db: Db,
  organizationId: string
): Promise<SampleClearCounts> {
  const scope = sampleScope(organizationId);
  const sampleEquipment = await db.equipment.findMany({
    where: scope,
    select: { id: true },
  });
  const sampleEqIds = sampleEquipment.map((row) => row.id);
  const workOrders = await db.workOrder.deleteMany({ where: scope });

  const remainingWos =
    sampleEqIds.length === 0
      ? []
      : await db.workOrder.findMany({
          where: { organizationId, equipmentId: { in: sampleEqIds } },
          select: { equipmentId: true },
        });
  const eqDeleteIds = idsNotReferenced(
    sampleEqIds,
    remainingWos.map((row) => row.equipmentId)
  );
  const equipment =
    eqDeleteIds.length === 0
      ? { count: 0 }
      : await db.equipment.deleteMany({
          where: { id: { in: eqDeleteIds }, organizationId, isSample: true },
        });

  const users = await db.user.deleteMany({ where: scope });

  const sampleDepts = await db.department.findMany({
    where: scope,
    select: { id: true },
  });
  const deptIds = sampleDepts.map((row) => row.id);
  const deptRefs =
    deptIds.length === 0
      ? []
      : await db.equipment.findMany({
          where: { organizationId, departmentId: { in: deptIds } },
          select: { departmentId: true },
        });
  const deptDeleteIds = idsNotReferenced(
    deptIds,
    deptRefs.map((row) => row.departmentId)
  );
  const departments =
    deptDeleteIds.length === 0
      ? { count: 0 }
      : await db.department.deleteMany({
          where: { id: { in: deptDeleteIds }, organizationId, isSample: true },
        });

  const sampleHospitals = await db.hospital.findMany({
    where: scope,
    select: { id: true },
  });
  const hospIds = sampleHospitals.map((row) => row.id);
  const referencedHospitalIds: Array<string | null> = [];
  if (hospIds.length > 0) {
    const [deptLeft, eqLeft, userLeft] = await Promise.all([
      db.department.findMany({
        where: { organizationId, hospitalId: { in: hospIds } },
        select: { hospitalId: true },
      }),
      db.equipment.findMany({
        where: { organizationId, hospitalId: { in: hospIds } },
        select: { hospitalId: true },
      }),
      db.user.findMany({
        where: { organizationId, hospitalId: { in: hospIds } },
        select: { hospitalId: true },
      }),
    ]);
    referencedHospitalIds.push(
      ...deptLeft.map((row) => row.hospitalId),
      ...eqLeft.map((row) => row.hospitalId),
      ...userLeft.map((row) => row.hospitalId)
    );
  }
  const hospDeleteIds = idsNotReferenced(hospIds, referencedHospitalIds);
  const hospitals =
    hospDeleteIds.length === 0
      ? { count: 0 }
      : await db.hospital.deleteMany({
          where: { id: { in: hospDeleteIds }, organizationId, isSample: true },
        });

  return {
    workOrders: workOrders.count,
    equipment: equipment.count,
    users: users.count,
    departments: departments.count,
    hospitals: hospitals.count,
    equipmentKept: sampleEqIds.length - eqDeleteIds.length,
    hospitalsKept: hospIds.length - hospDeleteIds.length,
  };
}
