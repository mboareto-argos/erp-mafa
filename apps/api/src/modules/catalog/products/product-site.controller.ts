import {
  Body,
  Controller,
  Delete,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { AppError } from '../../../common/errors/app-error';
import { JwtAuthGuard } from '../../tenancy/jwt-auth.guard';
import { PermissionsGuard } from '../../tenancy/permissions.guard';
import { RequirePermission } from '../../tenancy/require-permission.decorator';
import { CurrentTenant } from '../../tenancy/current-tenant.decorator';
import type { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { ProductImagesService } from './product-images.service';
import { ProductListingsService } from './product-listings.service';
import {
  addImageSchema,
  reorderImagesSchema,
  updateImageSchema,
  type AddImageDto,
  type ReorderImagesDto,
  type UpdateImageDto,
} from './dto/product-image.schema';
import {
  productListingSchema,
  variantListingSchema,
  type ProductListingDto,
  type VariantListingDto,
} from './dto/channel-listing.schema';
import { SITE_CHANNEL } from './site-publication';

function assertChannel(channel: string) {
  if (channel !== SITE_CHANNEL)
    throw new AppError(
      'CHANNEL_NOT_FOUND',
      'Canal desconhecido.',
      HttpStatus.NOT_FOUND,
    );
}

// Fase 2, PR-C (ADR-0009, itens 2 e 4): fotos com papel e ordem, e
// publicação por canal. A leitura vem junto do produto
// (GET /catalog/products/:id).
@Controller('catalog/products/:productId')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ProductSiteController {
  constructor(
    private readonly images: ProductImagesService,
    private readonly listings: ProductListingsService,
  ) {}

  @Post('images')
  @RequirePermission('manage_catalog')
  addImage(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(addImageSchema)) dto: AddImageDto,
  ) {
    return this.images.add(tenant, productId, dto);
  }

  @Put('images/order')
  @RequirePermission('manage_catalog')
  reorderImages(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(reorderImagesSchema)) dto: ReorderImagesDto,
  ) {
    return this.images.reorder(tenant, productId, dto);
  }

  @Patch('images/:imageId')
  @RequirePermission('manage_catalog')
  updateImage(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId') productId: string,
    @Param('imageId') imageId: string,
    @Body(new ZodValidationPipe(updateImageSchema)) dto: UpdateImageDto,
  ) {
    return this.images.update(tenant, productId, imageId, dto);
  }

  @Delete('images/:imageId')
  @RequirePermission('manage_catalog')
  removeImage(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId') productId: string,
    @Param('imageId') imageId: string,
  ) {
    return this.images.remove(tenant, productId, imageId);
  }

  @Put('channels/:channel')
  @RequirePermission('manage_catalog')
  setListing(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId') productId: string,
    @Param('channel') channel: string,
    @Body(new ZodValidationPipe(productListingSchema)) dto: ProductListingDto,
  ) {
    assertChannel(channel);
    return this.listings.setProduct(tenant, productId, dto);
  }

  @Put('variants/:variantId/channels/:channel')
  @RequirePermission('manage_catalog')
  setVariantListing(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId') productId: string,
    @Param('variantId') variantId: string,
    @Param('channel') channel: string,
    @Body(new ZodValidationPipe(variantListingSchema)) dto: VariantListingDto,
  ) {
    assertChannel(channel);
    return this.listings.setVariant(tenant, productId, variantId, dto);
  }
}
