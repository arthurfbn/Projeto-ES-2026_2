<script setup lang="ts">
import { computed } from 'vue'
import AppShell from '@/components/AppShell.vue'
import CardCarousel, { type CarouselCard } from '@/components/CardCarousel.vue'
import BarbershopSearch from '@/features/barbearias/components/BarbershopSearch.vue'
import ReceivedInvitations from '@/features/barbearias/components/ReceivedInvitations.vue'
import { useRecentBarbershops } from '@/features/agenda/queries'
import { useMe } from '@/features/conta/queries'
import OutstandingCharges from '@/features/pagamentos/components/OutstandingCharges.vue'
import CommissionProposals from '@/features/comissoes/components/CommissionProposals.vue'
import HealthStatus from '@/features/sistema/HealthStatus.vue'

/**
 * Início (ADR-0022): o mesmo feed para todo mundo, sem troca de visão. Mostra a busca com os
 * serviços da plataforma e o que existe para a pessoa: convites, barbearias que ela gerencia,
 * seus vínculos de barbeiro, as barbearias recentes e o atalho para Meus agendamentos.
 */
const { data: me, isPending, isError, refetch } = useMe()

const managed = computed<CarouselCard[]>(() =>
  (me.value?.managedBarbershops ?? []).map((shop) => ({
    id: shop.id,
    title: shop.name,
    detail: 'Gestão da barbearia',
    to: { name: 'barbershop', params: { barbershopId: shop.id } },
  })),
)

const { data: recent } = useRecentBarbershops(() => Boolean(me.value))
const recentCards = computed<CarouselCard[]>(() =>
  (recent.value ?? []).map((shop) => ({
    id: shop.id,
    title: shop.name,
    detail: 'Você já agendou aqui',
    to: { name: 'barbershop-page', params: { barbershopId: shop.id } },
  })),
)

const memberships = computed<CarouselCard[]>(() =>
  (me.value?.memberships ?? []).map((membership) => ({
    id: membership.id,
    title: membership.barbershopName,
    detail: membership.kind === 'gig' ? 'Diária' : 'Seu vínculo de barbeiro',
    to: { name: 'membership', params: { membershipId: membership.id } },
  })),
)

/** Página de quem ainda não entrou: o que o Shavey faz para cada perfil (README, "O que o MVP entrega"). */
const pitch = [
  {
    role: 'Cliente',
    title: 'Agenda em poucos toques',
    text: 'Acha a barbearia, escolhe o barbeiro e um horário livre e paga online ou no local. A política de cancelamento aparece antes de você confirmar.',
  },
  {
    role: 'Barbeiro',
    title: 'Uma agenda só, renda protegida',
    text: 'Todas as barbearias em que você trabalha numa agenda, sem conflito de horário. A comissão fica registrada, e mudança que te desfavorece só vale com o seu aceite. Cancelamento em cima da hora e falta têm regra: o cliente arca com a parte que não recupera.',
  },
  {
    role: 'Barbearia',
    title: 'Gestão sem caderno',
    text: 'Serviços, equipe, comissões e diárias num lugar só. Painel com faturamento, resultado e margem por barbeiro.',
  },
] as const
</script>

<template>
  <AppShell>
    <div
      v-if="isPending"
      class="h-40 animate-pulse rounded-xl bg-muted"
      aria-label="Carregando o início"
    />

    <section
      v-else-if="isError"
      class="flex flex-col gap-3 rounded-xl border bg-card p-5"
    >
      <p>Não foi possível carregar sua conta.</p>
      <button
        type="button"
        class="h-11 self-start rounded-md border px-4 font-semibold"
        @click="refetch()"
      >
        Tentar de novo
      </button>
    </section>

    <template v-else-if="me">
      <h1 class="font-display text-[2rem] font-extrabold leading-tight tracking-[-0.02em]">
        Olá, {{ me.user.name }}
      </h1>
      <BarbershopSearch />
      <OutstandingCharges />
      <CommissionProposals />
      <ReceivedInvitations />
      <CardCarousel
        title="Minhas barbearias"
        :cards="managed"
      />
      <CardCarousel
        title="Meus vínculos"
        :cards="memberships"
      />
      <CardCarousel
        title="Recentes"
        :cards="recentCards"
      />
      <RouterLink
        :to="{ name: 'schedule', query: { como: 'cliente' } }"
        class="flex h-13 items-center justify-between rounded-xl border bg-card px-4 font-display text-lg font-extrabold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        Meus agendamentos
        <span aria-hidden="true">›</span>
      </RouterLink>
    </template>

    <template v-else>
      <header class="flex flex-col gap-3">
        <h1 class="font-display text-[2.25rem] font-extrabold leading-[1.05] tracking-[-0.02em] sm:text-[2.625rem]">
          Passa a máquina na fila.
        </h1>
        <p class="text-lg text-muted-foreground">
          Agendamento e gestão de barbearias, com transparência para quem corta cabelo.
        </p>
      </header>
      <section class="flex flex-col gap-3 rounded-xl border bg-card p-5 sm:flex-row">
        <RouterLink
          :to="{ name: 'signup' }"
          class="flex h-13 flex-1 items-center justify-center rounded-md bg-primary px-4 font-display text-lg font-extrabold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Criar conta
        </RouterLink>
        <RouterLink
          :to="{ name: 'login' }"
          class="flex h-13 flex-1 items-center justify-center rounded-md border border-input px-4 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Entrar
        </RouterLink>
      </section>
      <section
        class="flex flex-col gap-3"
        aria-labelledby="pitch-title"
      >
        <h2
          id="pitch-title"
          class="sr-only"
        >
          O que o Shavey faz
        </h2>
        <article
          v-for="item in pitch"
          :key="item.role"
          class="flex flex-col gap-2 rounded-xl border bg-card p-5"
        >
          <span class="self-start rounded-full bg-accent px-3 py-0.5 text-sm font-semibold text-accent-foreground">
            {{ item.role }}
          </span>
          <h3 class="font-display text-xl font-extrabold">
            {{ item.title }}
          </h3>
          <p class="text-muted-foreground">
            {{ item.text }}
          </p>
        </article>
      </section>
      <HealthStatus />
    </template>
  </AppShell>
</template>
