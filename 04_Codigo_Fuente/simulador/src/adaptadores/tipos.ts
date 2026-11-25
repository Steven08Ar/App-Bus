import { EventoPosicion } from '../tipos';

export interface AdaptadorTransporte {
  readonly nombre: string;
  conectar(): Promise<void>;
  enviarPosicion(evento: EventoPosicion): Promise<void>;
  desconectar(): Promise<void>;
}
