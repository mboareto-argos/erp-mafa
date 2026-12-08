import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module';
import { CategoriesController } from './categories/categories.controller';
import { CategoriesService } from './categories/categories.service';
import { BrandsController } from './brands/brands.controller';
import { BrandsService } from './brands/brands.service';
import { ProductsController } from './products/products.controller';
import { ProductsService } from './products/products.service';
import { ProductVariantsController } from './products/product-variants.controller';
import { ProductVariantsService } from './products/product-variants.service';
import { ProductSiteController } from './products/product-site.controller';
import { ProductImagesService } from './products/product-images.service';
import { ProductListingsService } from './products/product-listings.service';
import { FragranceLinesController } from './fragrance-lines/fragrance-lines.controller';
import { FragranceLinesService } from './fragrance-lines/fragrance-lines.service';
import {
  OlfactoryProfileController,
  OlfactoryTermsController,
} from './olfactory/olfactory.controller';
import { OlfactoryTermsService } from './olfactory/olfactory-terms.service';
import { OlfactoryProfilesService } from './olfactory/olfactory-profiles.service';
import { PromotionsController } from './promotions/promotions.controller';
import { PromotionsService } from './promotions/promotions.service';

@Module({
  imports: [TenancyModule],
  controllers: [
    CategoriesController,
    BrandsController,
    ProductsController,
    ProductVariantsController,
    ProductSiteController,
    FragranceLinesController,
    OlfactoryTermsController,
    OlfactoryProfileController,
    PromotionsController,
  ],
  providers: [
    CategoriesService,
    BrandsService,
    ProductsService,
    ProductVariantsService,
    ProductImagesService,
    ProductListingsService,
    FragranceLinesService,
    OlfactoryTermsService,
    OlfactoryProfilesService,
    PromotionsService,
  ],
  exports: [ProductsService, PromotionsService],
})
export class CatalogModule {}
