import { useState } from "react";
import type { Bus, User } from "../contracts";
import { useCatalog } from "../hooks";
import { session } from "../session";
import { t } from "../text";
import {
  ActionFeedback,
  Dialog,
  field,
  formData,
  Notice,
  useAction,
} from "../ui";
import {
  activeFilter,
  EditButton,
  Records,
  StateBadge,
  useRecords,
} from "./table";

export default function Buses() {
  const records = useRecords<Bus>("/admin/buses");
  const [editor, setEditor] = useState<Bus | "new">();
  const [removal, setRemoval] = useState<Bus>();
  const removalAction = useAction();
  const operators = useCatalog<User>("/admin/users", { role: "BUS" });
  const user = editor === "new" ? undefined : editor;
  const action = useAction();
  function saved() {
    setEditor(undefined);
    setRemoval(undefined);
    records.refresh();
  }
  return (
    <>
      <div className="section-actions">
        <button className="primary" onClick={() => setEditor("new")}>
          {t.createBus}
        </button>
      </div>
      <Records
        state={records}
        title={t.buses}
        filters={[{ name: "q", label: t.search }, activeFilter]}
        columns={[
          { label: t.code, cell: (row) => <strong>{row.code}</strong> },
          { label: t.plate, cell: (row) => row.plate },
          { label: t.capacity, cell: (row) => row.capacity },
          {
            label: t.operator,
            cell: (row) =>
              operators.data?.find(
                (item) => item.id === row.assignedOperatorUserId,
              )?.name ??
              row.assignedOperatorUserId ??
              "—",
          },
          {
            label: t.status,
            cell: (row) => <StateBadge active={row.isActive} />,
          },
          {
            label: t.action,
            cell: (row) => (
              <div className="button-row">
                <EditButton label={row.code} onClick={() => setEditor(row)} />
                <button
                  className="quiet"
                  onClick={() => setRemoval(row)}
                  aria-label={"Retirar " + row.code}
                >
                  {t.retire}
                </button>
              </div>
            ),
          },
        ]}
      />
      {editor && (
        <Dialog
          title={user ? t.editBus : t.createBus}
          onClose={() => {
            if (!action.pending) setEditor(undefined);
          }}
        >
          <form
            className="form-stack"
            onSubmit={(event) => {
              const data = formData(event);
              const body = {
                code: field(data, "code").trim(),
                plate: field(data, "plate").trim(),
                capacity: Number(field(data, "capacity")),
                assignedOperatorUserId: field(data, "operator") || null,
                isActive: data.has("active"),
              };
              void action.run(async () => {
                await session.request(
                  "/admin/buses" + (user ? "/" + user.id : ""),
                  { method: user ? "PATCH" : "POST", body },
                );
                saved();
              });
            }}
          >
            <label>
              {t.code}
              <input
                name="code"
                required
                maxLength={32}
                defaultValue={user?.code}
              />
            </label>
            <label>
              {t.plate}
              <input
                name="plate"
                required
                maxLength={20}
                defaultValue={user?.plate}
              />
            </label>
            <label>
              {t.capacity}
              <input
                name="capacity"
                type="number"
                min={1}
                max={200}
                required
                defaultValue={user?.capacity ?? 40}
              />
            </label>
            <label>
              {t.operator}
              <select
                name="operator"
                defaultValue={user?.assignedOperatorUserId ?? ""}
              >
                <option value="">{t.noOperator}</option>
                {user?.assignedOperatorUserId &&
                  !operators.data?.some(
                    (item) => item.id === user.assignedOperatorUserId,
                  ) && (
                    <option value={user.assignedOperatorUserId}>
                      {user.assignedOperatorUserId}
                    </option>
                  )}
                {operators.data?.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            {operators.error && <Notice error>{operators.error}</Notice>}
            <label className="check">
              <input
                name="active"
                type="checkbox"
                defaultChecked={user?.isActive ?? true}
              />
              {t.busActive}
            </label>
            <ActionFeedback action={action} />
            <button type="submit" className="primary" disabled={action.pending}>
              {t.save}
            </button>
          </form>
        </Dialog>
      )}
      {removal && (
        <Dialog
          title={t.retireBus}
          onClose={() => {
            if (!removalAction.pending) setRemoval(undefined);
          }}
        >
          <p>
            Confirma el retiro de {removal.code}. Si el bus tiene viajes
            anteriores, quedará inactivo.
          </p>
          <ActionFeedback action={removalAction} />
          <button
            className="danger"
            disabled={removalAction.pending}
            onClick={() =>
              void removalAction.run(async () => {
                await session.request("/admin/buses/" + removal.id, {
                  method: "DELETE",
                });
                saved();
              })
            }
          >
            {t.confirmRetirement}
          </button>
        </Dialog>
      )}
    </>
  );
}
