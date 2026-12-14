import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
// `import type` — used bare in decorated signatures (see customer-auth.controller).
import type { Request, Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { OrderExchangeService } from './order-exchange.service';
import { OrdersService } from './orders.service';
import {
  CancelOrderDto,
  CreateGuestOrderDto,
  CreateOrderDto,
  GuestOrderAccountDto,
  ExportOrdersDto,
  GuestOrderTokenDto,
  TrackOrderDto,
  QueryOrdersDto,
  QuoteOrderDto,
  UpdateOrderStatusDto,
  ExchangeItemDto,
} from './dto/order.dto';
import { CustomerAuthGuard } from '../guards/customer-auth.guard';
import { AuthenticationGuard } from '../guards/authentication.guard';
import { AuthorizationGuard } from '../guards/authorization.guard';
import { Permissions } from '../decorators/permissions.decorator';
import { Resource } from '../roles/enums/resource.enum';
import { Action } from '../roles/enums/action.enum';
import { AuthThrottlerGuard } from '../guards/auth-throttler.guard';
import { RequireModules } from '../decorators/store-module.decorator';
import { StoreModule } from '../common/tenant/store-plan';
import { apiOrigin } from '../online-payments/api-origin';

type CustomerRequest = Request & { customerId?: string };

/** Pricing a basket. Public — the cart page uses it before anyone signs in. */
@RequireModules(StoreModule.ORDERS)
@Controller('orders/quote')
export class OrderQuoteController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  quote(@Body() dto: QuoteOrderDto) {
    return this.ordersService.quote(dto.items, dto.couponCode, dto.subZoneId);
  }
}

/**
 * Public order lookup by number plus email or phone. Rate limited hard, since
 * order numbers are sequential and this is the one place they can be probed.
 */
@RequireModules(StoreModule.ORDERS)
@Controller('orders/track')
export class OrderTrackingController {
  constructor(private readonly ordersService: OrdersService) {}

  @UseGuards(AuthThrottlerGuard)
  @Throttle({ default: { ttl: 15 * 60_000, limit: 10 } })
  @Post()
  track(@Body() dto: TrackOrderDto) {
    return this.ordersService.track(Number(dto.orderNumber), dto.contact);
  }
}

/**
 * Checkout without an account. Public, so each route is rate limited, and a
 * guest order is only ever readable with the secret token it was issued.
 */
@RequireModules(StoreModule.ORDERS)
@Controller('orders/guest')
export class GuestOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @UseGuards(AuthThrottlerGuard)
  @Post()
  create(@Body() dto: CreateGuestOrderDto, @Req() req: Request) {
    return this.ordersService.createGuest(dto, req.hostname, apiOrigin(req));
  }

  /** Asks the gateway whether a guest's online order was paid, when its confirmation is late. */
  @UseGuards(AuthThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 12 } })
  @Post(':id/pay/sync')
  paySync(@Param('id') id: string, @Body() dto: GuestOrderTokenDto) {
    return this.ordersService.syncGuest(id, dto.token);
  }

  /** Opens a payment for a guest's unpaid online order. */
  @UseGuards(AuthThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post(':id/pay')
  pay(@Param('id') id: string, @Body() dto: GuestOrderTokenDto, @Req() req: Request) {
    return this.ordersService.payGuest(id, dto.token, req.hostname, apiOrigin(req));
  }

  // POST rather than GET so the token stays out of access logs.
  @UseGuards(AuthThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Post(':id')
  findOne(@Param('id') id: string, @Body() dto: GuestOrderTokenDto) {
    return this.ordersService.findGuestOrder(id, dto.token);
  }

  @UseGuards(AuthThrottlerGuard)
  @Throttle({ default: { ttl: 15 * 60_000, limit: 5 } })
  @Post(':id/account')
  claimAccount(
    @Param('id') id: string,
    @Body() dto: GuestOrderAccountDto,
    @Req() req: Request,
  ) {
    return this.ordersService.claimGuestAccount(id, dto.token, dto.password, req.hostname);
  }
}

/**
 * The customer's side. Every route acts on the customer in the token, so one
 * customer can never read or cancel another's order.
 */
@RequireModules(StoreModule.ORDERS)
@Controller('orders/me')
@UseGuards(CustomerAuthGuard)
export class CustomerOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  create(@Body() dto: CreateOrderDto, @Req() req: CustomerRequest) {
    return this.ordersService.create(req.customerId!, dto, req.hostname, apiOrigin(req));
  }

  /** Asks the gateway whether the customer's online order was paid, when its confirmation is late. */
  @Throttle({ default: { ttl: 60_000, limit: 12 } })
  @Post(':id/pay/sync')
  paySync(@Param('id') id: string, @Req() req: CustomerRequest) {
    return this.ordersService.syncMine(req.customerId!, id);
  }

  /** Opens a payment for the customer's unpaid online order. */
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post(':id/pay')
  pay(@Param('id') id: string, @Req() req: CustomerRequest) {
    return this.ordersService.payMine(req.customerId!, id, req.hostname, apiOrigin(req));
  }

  @Get()
  findAll(@Query() query: QueryOrdersDto, @Req() req: CustomerRequest) {
    return this.ordersService.findAllMine(req.customerId!, query);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Req() req: CustomerRequest) {
    return this.ordersService.findMine(req.customerId!, id);
  }

  @Post(':id/cancel')
  cancel(
    @Param('id') id: string,
    @Body() dto: CancelOrderDto,
    @Req() req: CustomerRequest,
  ) {
    return this.ordersService.cancelByCustomer(req.customerId!, id, dto.reason, req.hostname);
  }
}

/** The store's side. */
@RequireModules(StoreModule.ORDERS)
@Controller('orders')
@UseGuards(AuthenticationGuard, AuthorizationGuard)
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly exchanges: OrderExchangeService,
  ) {}

  @Permissions([{ resource: Resource.ORDERS, actions: [Action.READ] }])
  @Get()
  findAll(@Query() query: QueryOrdersDto) {
    return this.ordersService.findAll(query);
  }

  /** Declared before `:id`, which would otherwise read "export" as an order id. */
  @Permissions([{ resource: Resource.ORDERS, actions: [Action.READ] }])
  @Get('export')
  async exportCsv(@Query() query: ExportOrdersDto, @Res() res: Response) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    // Rows go out as they are read; waiting on `drain` keeps a long export
    // from piling up in memory when the client reads slower than Mongo.
    await this.ordersService.exportCsv(query, (chunk) =>
      res.write(chunk) ? Promise.resolve() : new Promise((resolve) => res.once('drain', resolve)),
    );
    res.end();
  }

  @Permissions([{ resource: Resource.ORDERS, actions: [Action.READ] }])
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.ordersService.findOne(id);
  }

  /** Swaps units of a line for another item at the same price — a faulty piece replaced. */
  @Permissions([{ resource: Resource.ORDERS, actions: [Action.UPDATE] }])
  @Post(':id/exchange')
  exchange(@Param('id') id: string, @Body() dto: ExchangeItemDto, @Req() req: Request & { userId?: string }) {
    return this.exchanges.exchange(id, dto, req.userId);
  }

  @Permissions([{ resource: Resource.ORDERS, actions: [Action.UPDATE] }])
  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateOrderStatusDto,
    @Req() req: Request & { userId?: string },
  ) {
    return this.ordersService.updateStatus(id, dto.status, dto.note, req.userId, req.hostname);
  }
}
