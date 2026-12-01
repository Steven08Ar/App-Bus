import { useState } from "react";
import { ApiError, errorText } from "../api";
import type { Role, User } from "../contracts";
import { session } from "../session";
import { roles, t } from "../text";
import { ActionFeedback, Dialog, field, formData, useAction } from "../ui";
import {
  activeFilter,
  EditButton,
  option,
  Records,
  StateBadge,
  useRecords,
} from "./table";

export const roleOptions = Object.entries(roles).map(([key, label]) =>
  option(key, label),
);
export function userSaveError(error: unknown, user?: User) {
  if (
    error instanceof ApiError &&
    error.statusCode === 409 &&
    user?.role === "ADMIN" &&
    /últim|ultim/i.test(error.message)
  )
    return t.lastAdmin;
  return errorText(error);
}

export function UserEditor({
  user,
  onClose,
  onSaved,
}: {
  user?: User;
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  return (
    <Dialog
      title={user ? t.editUser : t.createUser}
      onClose={() => {
        if (!action.pending) onClose();
      }}
    >
      <form
        className="form-stack"
        onSubmit={(event) => {
          const data = formData(event);
          const base = {
            name: field(data, "name").trim(),
            role: field(data, "role") as Role,
            isActive: data.has("active"),
          };
          const password = field(data, "password");
          void action.run(
            async () => {
              if (user) {
                const updated = await session.request<User>(
                  "/admin/users/" + user.id,
                  {
                    method: "PATCH",
                    body: {
                      ...base,
                      ...(password ? { newPassword: password } : {}),
                    },
                  },
                );
                if (session.getSnapshot().user?.id === user.id) {
                  if (
                    updated.role !== user.role ||
                    !updated.isActive ||
                    password
                  )
                    session.clear();
                  else session.updateUser(updated);
                }
              } else
                await session.request("/admin/users", {
                  method: "POST",
                  body: { ...base, email: field(data, "email"), password },
                });
              onSaved();
            },
            undefined,
            (error) => userSaveError(error, user),
          );
        }}
      >
        <label>
          {t.name}
          <input
            name="name"
            required
            minLength={2}
            maxLength={120}
            defaultValue={user?.name}
          />
        </label>
        <label>
          {t.email}
          <input
            name="email"
            type="email"
            required
            maxLength={254}
            defaultValue={user?.email}
            readOnly={!!user}
          />
        </label>
        <label>
          {user ? t.optionalPassword : t.password}
          <input
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            required={!user}
          />
        </label>
        <label>
          {t.role}
          <select name="role" defaultValue={user?.role ?? "USUARIO"}>
            {roleOptions.map((item) => (
              <option key={item.value} value={item.value}>
                {item.text}
              </option>
            ))}
          </select>
        </label>
        <label className="check">
          <input
            name="active"
            type="checkbox"
            defaultChecked={user?.isActive ?? true}
          />
          {t.accountActive}
        </label>
        <ActionFeedback action={action} />
        <button className="primary" type="submit" disabled={action.pending}>
          {action.pending ? t.saving : t.save}
        </button>
      </form>
    </Dialog>
  );
}

export default function Users() {
  const records = useRecords<User>("/admin/users");
  const [editor, setEditor] = useState<User | "new">();
  return (
    <>
      <div className="section-actions">
        <button className="primary" onClick={() => setEditor("new")}>
          {t.createUser}
        </button>
      </div>
      <Records
        state={records}
        title={t.users}
        filters={[
          { name: "q", label: t.search },
          { name: "role", label: t.role, options: roleOptions },
          activeFilter,
        ]}
        columns={[
          { label: t.name, cell: (row) => <strong>{row.name}</strong> },
          { label: t.email, cell: (row) => row.email },
          { label: t.role, cell: (row) => roles[row.role] },
          {
            label: t.status,
            cell: (row) => <StateBadge active={row.isActive} />,
          },
          {
            label: t.action,
            cell: (row) => (
              <EditButton label={row.name} onClick={() => setEditor(row)} />
            ),
          },
        ]}
      />
      {editor && (
        <UserEditor
          user={editor === "new" ? undefined : editor}
          onClose={() => setEditor(undefined)}
          onSaved={() => {
            setEditor(undefined);
            records.refresh();
          }}
        />
      )}
    </>
  );
}
