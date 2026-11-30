import { Module, type OnModuleInit } from '@nestjs/common';
import { PrivacyRegistry } from '../privacy-registry/privacy-registry.service';
import { QrModule } from '../qr/qr.module';
import { AdminBoardingsService } from './admin-boardings.service';
import { BoardingsPrivacyContributor } from './boardings-privacy.contributor';
import {
  AdminBoardingsController,
  BoardingsController,
} from './boardings.controller';
import { BoardingsService } from './boardings.service';

@Module({
  imports: [QrModule],
  controllers: [BoardingsController, AdminBoardingsController],
  providers: [
    BoardingsService,
    AdminBoardingsService,
    BoardingsPrivacyContributor,
  ],
})
export class BoardingsModule implements OnModuleInit {
  constructor(
    private readonly registry: PrivacyRegistry,
    private readonly contributor: BoardingsPrivacyContributor,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.contributor);
  }
}
