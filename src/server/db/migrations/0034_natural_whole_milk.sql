-- Rename the product from "Fresh Whole Milk" to "Natural Whole Milk".
alter table batches alter column product set default 'Natural Whole Milk';
update batches set product = 'Natural Whole Milk' where product = 'Fresh Whole Milk';
