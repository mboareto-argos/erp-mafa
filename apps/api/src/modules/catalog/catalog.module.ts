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

@Module({
  imports: [TenancyModule],
  controllers: [
    CategoriesController,
    BrandsController,
    ProductsController,
    ProductVariantsController,
    ProductSiteController,
    FragranceLinesController,
  ],
  providers: [
    CategoriesService,
    BrandsService,
    ProductsService,
    ProductVariantsService,
    ProductImagesService,
    ProductListingsService,
    FragranceLinesService,
  ],
  exports: [ProductsService],
})
export class CatalogModule {}
