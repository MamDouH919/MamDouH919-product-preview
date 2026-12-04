import {
  Body,
  Controller,
  Get,
  Patch,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { NoFilesInterceptor } from '@nestjs/platform-express';
import { SettingsService } from './settings.service';
import { UpdateSettingDto } from './dto/update-setting.dto';
import { AuthenticationGuard } from '../guards/authentication.guard';
import { AuthorizationGuard } from '../guards/authorization.guard';
import { Permissions } from '../decorators/permissions.decorator';
import { Resource } from '../roles/enums/resource.enum';
import { Action } from '../roles/enums/action.enum';
import { parseNestedBody } from '../common/helpers/parse-nested-body';
import { TenantConnectionService } from '../common/helpers/dynamic-connection';
import type { Request } from 'express';

@Controller('settings')
export class SettingsController {
  constructor(
    private readonly settingsService: SettingsService,
    private readonly tenants: TenantConnectionService,
  ) {}

  /**
   * Public. Carries what the platform sets for the store: its logo, colour
   * and currency label, and the plan the storefront and dashboard shape themselves around.
   */
  @Get()
  async get(@Req() req: Request) {
    const setting = await this.settingsService.get();
    const host: string = req['tenant'] ?? req.hostname;
    return {
      ...setting.toJSON(),
      // After the spread: an older store's document may still hold its own.
      favicon: undefined,
      currency: undefined,
      ...this.tenants.getStoreInfo(host),
      ...this.tenants.getBranding(host),
      plan: this.tenants.getPlan(host),
      modules: this.tenants.getModules(host),
      ...this.tenants.getLanguages(host),
    };
  }

  /**
   * Public. The languages the storefront is published in and the one "/"
   * opens in. Read from the tenant registry in memory, so the frontend's proxy
   * can ask on its routing path without a database read.
   */
  @Get('languages')
  languages(@Req() req: Request) {
    return this.tenants.getLanguages(req['tenant'] ?? req.hostname);
  }

  /**
   * Public. The storefront's titles, descriptions, icons and analytics IDs, as
   * set on the platform dashboard; all of it ends up in the pages' HTML. Read
   * from the tenant registry in memory.
   */
  @Get('seo')
  seo(@Req() req: Request) {
    return this.tenants.getSeo(req['tenant'] ?? req.hostname);
  }

  // A role decides who may change the store's settings, as for mail settings —
  // being signed in to the dashboard is not enough.
  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.SETTINGS, actions: [Action.UPDATE] }])
  @Patch()
  // The form arrives as multipart, with no files in it.
  @UseInterceptors(NoFilesInterceptor())
  update(
    @Body() body: any,
    @Req() req: { userId: string },
  ) {
    const dto: UpdateSettingDto = parseNestedBody(body);
    return this.settingsService.update(dto, req.userId);
  }
}
