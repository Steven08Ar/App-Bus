import { useState } from "react";
import type { Boarding, PrivacyRequest, QrKey, Trip } from "../contracts";
import { useQuery } from "../hooks";
import { session } from "../session";
import { date, t } from "../text";
import {
  ActionFeedback,
  Dialog,
  field,
  formData,
  Loading,
  Notice,
  useAction,
} from "../ui";
import { option, Records, Table, useRecords, type Filter } from "./table";

const labels: Record<string, string> = {
  EN_CURSO: t.inProgress,
  FINALIZADO: t.ended,
  CANCELADO: t.cancelled,
  ACTIVE: t.keyActive,
  VERIFY_ONLY: t.keyVerification,
  REVOKED: t.keyRevoked,
  EXPORT: t.exportRequest,
  DELETE: t.deleteRequest,
  PENDIENTE: t.pendingRequest,
  COMPLETADA: t.completedRequest,
  RECHAZADA: t.rejectedRequest,
};
const status = (value: string) => labels[value] ?? value;
const selection = (...values: string[]) =>
  values.map((value) => option(value, status(value)));
const timeFilters: Filter[] = [
  { name: "from", label: t.fromLocal, type: "datetime-local" },
  { name: "to", label: t.toLocal, type: "datetime-local" },
];
const resourceFilters: Filter[] = [
  { name: "routeId", label: t.routeId },
  { name: "busId", label: t.busId },
];

export function Trips() {
  const records = useRecords<Trip>("/admin/trips");
  const [closing, setClosing] = useState<Trip>();
  const action = useAction();
  return (
    <>
      <Records
        state={records}
        title={t.trips}
        filters={[
          {
            name: "status",
            label: t.status,
            options: selection("EN_CURSO", "FINALIZADO", "CANCELADO"),
          },
          ...resourceFilters,
          ...timeFilters,
        ]}
        columns={[
          {
            label: t.bus,
            cell: (row) => (
              <strong>
                {row.busCode} · {row.plate}
              </strong>
            ),
          },
          {
            label: t.route,
            cell: (row) => row.routeCode + " · " + row.routeName,
          },
          {
            label: t.status,
            cell: (row) => <span className="badge">{status(row.status)}</span>,
          },
          { label: t.started, cell: (row) => date(row.startedAt) },
          { label: t.finished, cell: (row) => date(row.endedAt) },
          { label: t.lastPosition, cell: (row) => date(row.lastPositionAt) },
          { label: t.operatorId, cell: (row) => row.operatorUserId ?? "—" },
          {
            label: t.action,
            cell: (row) =>
              row.status === "EN_CURSO" ? (
                <button className="quiet" onClick={() => setClosing(row)}>
                  {t.closeTrip}
                </button>
              ) : (
                "—"
              ),
          },
        ]}
      />
      {closing && (
        <Dialog
          title={t.closeTrip}
          onClose={() => {
            if (!action.pending) setClosing(undefined);
          }}
        >
          <p>
            Confirma el cierre del viaje de {closing.busCode} en{" "}
            {closing.routeCode}.
          </p>
          <form
            className="form-stack"
            onSubmit={(event) => {
              const data = formData(event);
              void action.run(async () => {
                await session.request("/trips/" + closing.id + "/end", {
                  method: "POST",
                  body: { status: field(data, "status") },
                });
                setClosing(undefined);
                records.refresh();
              });
            }}
          >
            <label>
              {t.tripResult}
              <select name="status">
                <option value="FINALIZADO">{t.ended}</option>
                <option value="CANCELADO">{t.cancelled}</option>
              </select>
            </label>
            <ActionFeedback action={action} />
            <button className="primary" disabled={action.pending}>
              {t.confirmCloseTrip}
            </button>
          </form>
        </Dialog>
      )}
    </>
  );
}

export function Boardings() {
  const records = useRecords<Boarding>("/admin/boardings");
  return (
    <Records
      state={records}
      title={t.boardings}
      filters={[
        { name: "tripId", label: t.tripId },
        ...resourceFilters,
        ...timeFilters,
      ]}
      columns={[
        { label: t.bus, cell: (row) => <strong>{row.busCode}</strong> },
        { label: t.route, cell: (row) => row.routeCode },
        { label: t.stop, cell: (row) => row.stopCode ?? "—" },
        { label: t.scanned, cell: (row) => date(row.scannedAt) },
        { label: t.synchronized, cell: (row) => date(row.syncedAt) },
        { label: t.offline, cell: (row) => (row.wasOffline ? t.yes : t.no) },
        { label: t.boardingTrip, cell: (row) => row.tripId },
        { label: t.passengerId, cell: (row) => row.passengerUserId ?? "—" },
        { label: t.operatorId, cell: (row) => row.operatorUserId ?? "—" },
      ]}
    />
  );
}

export function PrivacyRequests() {
  const records = useRecords<PrivacyRequest>("/admin/privacy-requests");
  return (
    <Records
      state={records}
      title={t.privacyRequests}
      filters={[
        {
          name: "requestType",
          label: t.requestType,
          options: selection("EXPORT", "DELETE"),
        },
        {
          name: "status",
          label: t.status,
          options: selection("PENDIENTE", "COMPLETADA", "RECHAZADA"),
        },
      ]}
      columns={[
        {
          label: t.request,
          cell: (row) => <strong>{status(row.requestType)}</strong>,
        },
        {
          label: t.status,
          cell: (row) => <span className="badge">{status(row.status)}</span>,
        },
        { label: t.requested, cell: (row) => date(row.requestedAt) },
        { label: t.completedRequest, cell: (row) => date(row.completedAt) },
        { label: t.summary, cell: (row) => row.summary ?? "—" },
        { label: t.userId, cell: (row) => row.userId ?? "—" },
      ]}
    />
  );
}

export function RotationDialog({
  emergency,
  onClose,
  onSaved,
}: {
  emergency: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  const [confirmed, setConfirmed] = useState(false);
  return (
    <Dialog
      title={emergency ? t.emergencyRotation : t.rotateKey}
      onClose={() => {
        if (!action.pending) onClose();
      }}
    >
      <form
        className="form-stack"
        onSubmit={(event) => {
          const data = formData(event);
          if (emergency && !confirmed) return;
          void action.run(async () => {
            await session.request("/admin/qr/keys/rotate", {
              method: "POST",
              body: {
                emergencyRevokePrevious: emergency,
                graceHours: emergency ? 0 : Number(field(data, "grace")),
              },
            });
            onSaved();
          });
        }}
      >
        {emergency ? (
          <>
            <Notice error>{t.confirmEmergency}</Notice>
            <label className="check">
              <input
                type="checkbox"
                checked={confirmed}
                required
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              {t.confirmImmediateRevocation}
            </label>
          </>
        ) : (
          <>
            <p>{t.keyGraceIntro}</p>
            <label>
              {t.graceHours}
              <input
                name="grace"
                type="number"
                min={0}
                max={168}
                defaultValue={72}
                required
              />
            </label>
          </>
        )}
        <ActionFeedback action={action} />
        <button
          className={emergency ? "danger" : "primary"}
          disabled={action.pending || (emergency && !confirmed)}
        >
          {emergency ? t.revokeAndRotate : t.confirmRotation}
        </button>
      </form>
    </Dialog>
  );
}

export function QrKeys() {
  const [revision, setRevision] = useState(0);
  const [rotation, setRotation] = useState<"standard" | "emergency">();
  const keys = useQuery<{ items: QrKey[] }>(
    "/admin/qr/keys",
    undefined,
    revision,
  );
  return (
    <>
      <div className="section-actions">
        <button className="primary" onClick={() => setRotation("standard")}>
          {t.rotateKey}
        </button>
        <button
          className="danger-outline"
          onClick={() => setRotation("emergency")}
        >
          {t.emergencyRotation}
        </button>
      </div>
      <section className="surface records">
        {keys.loading && <Loading />}
        {keys.error && (
          <>
            <Notice error>{keys.error}</Notice>
            <button onClick={() => setRevision((value) => value + 1)}>
              {t.retry}
            </button>
          </>
        )}
        {keys.data && (
          <Table
            caption={t.qrKeys}
            rows={keys.data.items}
            rowKey={(item) => item.kid}
            columns={[
              { label: t.keyId, cell: (item) => <strong>{item.kid}</strong> },
              { label: t.algorithm, cell: (item) => item.algorithm },
              { label: t.status, cell: (item) => status(item.status) },
              { label: t.activated, cell: (item) => date(item.activatedAt) },
              {
                label: t.verifiesUntil,
                cell: (item) => date(item.verifyUntil),
              },
              { label: t.keyRevoked, cell: (item) => date(item.revokedAt) },
            ]}
          />
        )}
      </section>
      {rotation && (
        <RotationDialog
          emergency={rotation === "emergency"}
          onClose={() => setRotation(undefined)}
          onSaved={() => {
            setRotation(undefined);
            setRevision((value) => value + 1);
          }}
        />
      )}
    </>
  );
}
