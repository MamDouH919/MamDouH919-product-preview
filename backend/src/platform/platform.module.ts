import { Module } from '@nestjs/common';
import { PlatformAuthController, PlatformBackupsController, PlatformErrorsController, PlatformPriceChangesController, PlatformSeoController, PlatformStorefrontsController, PlatformTenantsController } from './platform.controller';
import { BackupModule } from '../backup/backup.module';
import { PlatformAuthService } from './platform-auth.service';
import { PlatformSeoService } from './platform-seo.service';
import { PlatformTenantsService } from './platform-tenants.service';

/**
 * The platform dashboard's API: one admin from the environment manages the
 * tenant registry (TenantConnectionService, from the global TenantModule).
 */
@Module({
  imports: [BackupModule],
  controllers: [PlatformAuthController, PlatformTenantsController, PlatformSeoController, PlatformStorefrontsController, PlatformBackupsController, PlatformErrorsController, PlatformPriceChangesController],
  providers: [PlatformAuthService, PlatformTenantsService, PlatformSeoService],
})
export class PlatformModule {}
