-- #29 (spec 002, R8; ADR-0021): "rua" vira logradouro. Etapa expand: a coluna nova entra, recebe o
-- que já existe e passa a ser a lida; `street` continua (a API grava nas duas) até a #31.
ALTER TABLE "barbershops" ADD COLUMN "address_line" TEXT;
UPDATE "barbershops" SET "address_line" = "street";
ALTER TABLE "barbershops" ALTER COLUMN "address_line" SET NOT NULL;
