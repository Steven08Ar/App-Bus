import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrivacyRegistry } from '../privacy-registry/privacy-registry.service';

export interface RetentionRunResult {
  startedAt: string;
  total: number;
  byContributor: Record<string, number>;
  failed: string[];
}

/** Primera ejecución poco después de arrancar, para no depender de reinicios. */
const FIRST_RUN_DELAY_MS = 60_000;

/**
 * Purga diaria según los plazos RETENTION_*_DAYS: llama a purgeExpired de
 * cada contribuyente del registro de privacidad. Los registros solo contienen
 * nombres de contribuyentes y cantidades, nunca datos personales.
 */
@Injectable()
export class RetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RetentionService.name);
  private firstRun?: ReturnType<typeof setTimeout>;
  private interval?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    private readonly registry: PrivacyRegistry,
    private readonly configService: ConfigService,
  ) {}

  onModuleInit(): void {
    if (this.configService.get<boolean>('RETENTION_JOB_ENABLED') === false) {
      return;
    }
    const minutes =
      this.configService.get<number>('RETENTION_JOB_INTERVAL_MINUTES') ?? 1440;
    this.firstRun = setTimeout(() => void this.runSafely(), FIRST_RUN_DELAY_MS);
    this.firstRun.unref?.();
    this.interval = setInterval(() => void this.runSafely(), minutes * 60_000);
    this.interval.unref?.();
  }

  onModuleDestroy(): void {
    if (this.firstRun) clearTimeout(this.firstRun);
    if (this.interval) clearInterval(this.interval);
  }

  /** Ejecuta la purga una vez. Un contribuyente que falla no detiene a los demás. */
  async runOnce(now: Date = new Date()): Promise<RetentionRunResult> {
    const result: RetentionRunResult = {
      startedAt: now.toISOString(),
      total: 0,
      byContributor: {},
      failed: [],
    };
    for (const contributor of this.registry.list()) {
      try {
        const affected = await contributor.purgeExpired(now);
        result.byContributor[contributor.key] = affected;
        result.total += affected;
      } catch (error) {
        result.failed.push(contributor.key);
        this.logger.error(
          `Falló la purga del contribuyente "${contributor.key}": ${(error as Error).name}`,
        );
      }
    }
    this.logger.log(
      `Retención aplicada: ${result.total} filas afectadas ${JSON.stringify(result.byContributor)}`,
    );
    return result;
  }

  private async runSafely(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      await this.runOnce();
    } finally {
      this.running = false;
    }
  }
}
