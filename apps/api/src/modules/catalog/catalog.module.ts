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

@Module({
  imports: [TenancyModule],
  controllers: [
    CategoriesController,
    BrandsController,
    ProductsController,
    ProductVariantsController,
  ],
  providers: [
    CategoriesService,
    BrandsService,
    ProductsService,
    ProductVariantsService,
  ],
  exports: [ProductsService],
})
export class CatalogModule {}
