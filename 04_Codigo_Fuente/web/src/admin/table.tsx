import { useState, type ReactNode } from "react";
import type { Query } from "../api";
import type { Page } from "../contracts";
import { useQuery } from "../hooks";
import { t } from "../text";
import { Loading, Notice, formData } from "../ui";

export type Column<T> = { label: string; cell: (row: T) => ReactNode };
export type Filter = {
  name: string;
  label: string;
  type?: string;
  options?: { value: string; text: string }[];
};
export const option = (value: string, text: string) => ({ value, text });
export const activeFilter: Filter = {
  name: "isActive",
  label: t.status,
  options: [option("true", t.active), option("false", t.inactive)],
};

export function useRecords<T>(path: string) {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<Query>({});
  const [revision, setRevision] = useState(0);
  const change = (query: Query) => {
    setFilters(query);
    setPage(1);
  };
  const refresh = () => setRevision((value) => value + 1);
  return {
    ...useQuery<Page<T>>(path, { ...filters, page, limit: 20 }, revision),
    page,
    setPage,
    change,
    refresh,
  };
}

export function Filters({
  fields,
  onApply,
}: {
  fields: Filter[];
  onApply: (query: Query) => void;
}) {
  if (!fields.length) return null;
  return (
    <form
      className="filters"
      onSubmit={(event) => {
        const data = formData(event);
        const query: Query = {};
        for (const filter of fields) {
          const value = String(data.get(filter.name) ?? "").trim();
          if (value)
            query[filter.name] =
              filter.type === "datetime-local"
                ? new Date(value).toISOString()
                : value;
        }
        onApply(query);
      }}
    >
      {fields.map((filter) => (
        <label key={filter.name}>
          {filter.label}
          {filter.options ? (
            <select name={filter.name}>
              <option value="">{t.all}</option>
              {filter.options.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.text}
                </option>
              ))}
            </select>
          ) : (
            <input
              name={filter.name}
              type={filter.type ?? "text"}
              maxLength={filter.name === "q" ? 60 : undefined}
            />
          )}
        </label>
      ))}
      <button type="submit">{t.apply}</button>
    </form>
  );
}

export function Table<T>({
  rows,
  columns,
  rowKey,
  caption,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  caption: string;
}) {
  if (!rows.length) return <p className="muted empty">{t.empty}</p>;
  return (
    <div
      className="table-scroll"
      tabIndex={0}
      role="region"
      aria-label={caption}
    >
      <table>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.label} scope="col">
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((column) => (
                <td key={column.label}>{column.cell(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Records<T extends { id: string }>({
  state,
  filters = [],
  columns,
  title,
}: {
  state: ReturnType<typeof useRecords<T>>;
  filters?: Filter[];
  columns: Column<T>[];
  title: string;
}) {
  const total = state.data?.total ?? 0;
  if (
    !state.loading &&
    state.data &&
    state.page > 1 &&
    !state.data.items.length
  ) {
    return (
      <section className="surface records">
        <Filters fields={filters} onApply={state.change} />
        <p className="muted">{t.empty}</p>
        <button onClick={() => state.setPage(state.page - 1)}>
          {t.previous}
        </button>
      </section>
    );
  }
  return (
    <section className="surface records">
      <Filters fields={filters} onApply={state.change} />
      {state.loading && <Loading />}
      {state.error && (
        <>
          <Notice error>{state.error}</Notice>
          <button onClick={state.refresh}>{t.retry}</button>
        </>
      )}
      {state.data && (
        <>
          <Table
            rows={state.data.items}
            columns={columns}
            rowKey={(row) => row.id}
            caption={title}
          />
          <div className="pagination">
            <span>
              {total} registros · Página {state.page}
            </span>
            <div className="button-row">
              <button
                disabled={state.page <= 1}
                onClick={() => state.setPage(state.page - 1)}
              >
                {t.previous}
              </button>
              <button
                disabled={state.page * state.data.limit >= total}
                onClick={() => state.setPage(state.page + 1)}
              >
                {t.next}
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

export function StateBadge({ active }: { active: boolean }) {
  return (
    <span className={active ? "badge positive" : "badge"}>
      {active ? t.active : t.inactive}
    </span>
  );
}

export function EditButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      className="quiet"
      aria-label={t.edit + " " + label}
      type="button"
      onClick={onClick}
    >
      {t.edit}
    </button>
  );
}
