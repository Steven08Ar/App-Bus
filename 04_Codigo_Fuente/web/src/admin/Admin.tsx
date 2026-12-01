import type { Theme } from "../config";
import Passenger from "../Passenger";
import { t } from "../text";
import Buses from "./Buses";
import { Routes, Stops } from "./CatalogMaps";
import { Boardings, PrivacyRequests, QrKeys, Trips } from "./Operations";
import Users from "./Users";

const sections = [
  { id: "usuarios", title: t.users },
  { id: "seguimiento", title: t.tracking },
  { id: "buses", title: t.buses },
  { id: "paradas", title: t.stops },
  { id: "rutas", title: t.routes },
  { id: "viajes", title: t.trips },
  { id: "abordajes", title: t.boardings },
  { id: "privacidad", title: t.privacyRequests },
  { id: "claves", title: t.qrKeys },
];

export default function Admin({ path, theme }: { path: string; theme: Theme }) {
  const section =
    sections.find((item) => "/admin/" + item.id === path) ?? sections[0];
  return (
    <main className="container admin-layout" id="contenido">
      <aside className="surface admin-sidebar">
        <p className="eyebrow">{t.admin}</p>
        <nav aria-label={t.adminSections}>
          {sections.map((item) => (
            <a
              key={item.id}
              href={"#/admin/" + item.id}
              aria-current={item.id === section.id ? "page" : undefined}
            >
              {item.title}
            </a>
          ))}
        </nav>
      </aside>
      <div className="admin-content">
        <header className="page-heading">
          <div>
            <p className="eyebrow">{t.admin}</p>
            <h1>{section.title}</h1>
          </div>
        </header>
        {section.id === "usuarios" && <Users />}
        {section.id === "seguimiento" && (
          <div className="admin-live">
            <Passenger theme={theme} embedded />
          </div>
        )}
        {section.id === "buses" && <Buses />}
        {section.id === "paradas" && <Stops theme={theme} />}
        {section.id === "rutas" && <Routes theme={theme} />}
        {section.id === "viajes" && <Trips />}
        {section.id === "abordajes" && <Boardings />}
        {section.id === "privacidad" && <PrivacyRequests />}
        {section.id === "claves" && <QrKeys />}
      </div>
    </main>
  );
}
