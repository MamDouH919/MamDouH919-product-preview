import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { OffersService, offerImageStorage } from './offers.service';
import { CreateOfferDto, OfferBannerDto, UpdateOfferDto } from './dto/offer.dto';
import { AuthenticationGuard } from '../guards/authentication.guard';
import { AuthorizationGuard } from '../guards/authorization.guard';
import { Permissions } from '../decorators/permissions.decorator';
import { Resource } from '../roles/enums/resource.enum';
import { Action } from '../roles/enums/action.enum';
import { RequireModules } from '../decorators/store-module.decorator';
import { StoreModule } from '../common/tenant/store-plan';

/** Boxes are bought through checkout, so they live with orders. */
@RequireModules(StoreModule.ORDERS)
@Controller('offers')
export class OffersController {
  constructor(private readonly offersService: OffersService) {}

  // ── Storefront ────────────────────────────────────────────────────────────

  @Get('public')
  listPublic(@Query('home') home?: string) {
    return this.offersService.listPublic(home === 'true' || home === '1');
  }

  /** Declared before `public/:slug`, which would otherwise take "banners" for a slug. */
  @Get('public/banners')
  listBanners() {
    return this.offersService.listBanners();
  }

  @Get('public/:slug')
  getPublic(@Param('slug') slug: string) {
    return this.offersService.getPublic(slug);
  }

  // ── Admin ─────────────────────────────────────────────────────────────────

  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.OFFERS, actions: [Action.READ] }])
  @Get()
  findAll() {
    return this.offersService.findAll();
  }

  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.OFFERS, actions: [Action.READ] }])
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.offersService.findOne(id);
  }

  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.OFFERS, actions: [Action.CREATE] }])
  @Post()
  create(@Body() dto: CreateOfferDto) {
    return this.offersService.create(dto);
  }

  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.OFFERS, actions: [Action.UPDATE] }])
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateOfferDto) {
    return this.offersService.update(id, dto);
  }

  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.OFFERS, actions: [Action.UPDATE] }])
  @Post(':id/image')
  @UseInterceptors(FileInterceptor('image', { storage: offerImageStorage }))
  setImage(@Param('id') id: string, @UploadedFile() file?: Express.Multer.File) {
    return this.offersService.setImage(id, file);
  }

  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.OFFERS, actions: [Action.UPDATE] }])
  @Put(':id/banner')
  setBanner(@Param('id') id: string, @Body() dto: OfferBannerDto) {
    return this.offersService.setBanner(id, dto);
  }

  /** With a file, the banner's own picture; without one, back to the box's. */
  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.OFFERS, actions: [Action.UPDATE] }])
  @Post(':id/banner/image')
  @UseInterceptors(FileInterceptor('image', { storage: offerImageStorage }))
  setBannerImage(@Param('id') id: string, @UploadedFile() file?: Express.Multer.File) {
    return this.offersService.setBannerImage(id, file);
  }

  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.OFFERS, actions: [Action.DELETE] }])
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.offersService.remove(id);
  }
}
