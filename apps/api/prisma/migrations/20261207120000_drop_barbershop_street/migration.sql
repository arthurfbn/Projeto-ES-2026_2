-- #31 (spec 002, R8; ADR-0021): etapa contract do logradouro. Desde a #29 a API lê só `address_line`;
-- só rode depois que a #29 estiver em produção (a versão anterior da API ainda grava `street`).
ALTER TABLE "barbershops" DROP COLUMN "street";
