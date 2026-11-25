import { EventoPosicion } from '../tipos';
import { AdaptadorTransporte } from './tipos';

export type ImpresorConsola = (linea: string) => void;

export class AdaptadorConsola implements AdaptadorTransporte {
  public readonly nombre = 'consola';
  private readonly imprimir: ImpresorConsola;

  constructor(imprimir: ImpresorConsola = (linea) => console.log(linea)) {
    this.imprimir = imprimir;
  }

  async conectar(): Promise<void> {
    this.imprimir('[simulador] Modo consola activo (sin conexión a backend).');
  }

  async enviarPosicion(evento: EventoPosicion): Promise<void> {
    const estado = evento.enParada
      ? `EN PARADA (${evento.paradaActualNombre ?? evento.paradaActualId ?? 'sin nombre'})`
      : `EN RUTA ${evento.velocidadKmh.toFixed(1)} km/h`;
    const porcentaje = (evento.progresoRuta * 100).toFixed(1);
    const lat = evento.posicion.lat.toFixed(6);
    const lng = evento.posicion.lng.toFixed(6);

    this.imprimir(
      `[${evento.timestamp}] ${evento.placa} (${evento.rutaCodigo}) | ${lat}, ${lng} | rumbo ${evento.rumboGrados.toFixed(1)}° | ${porcentaje}% | ${estado}`,
    );
  }

  async desconectar(): Promise<void> {
    this.imprimir('[simulador] Modo consola finalizado.');
  }
}
