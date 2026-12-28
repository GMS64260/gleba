# Dockerfile multi-stage pour Gleba

# ==========================================
# Stage 1: Dependencies
# ==========================================
FROM node:24-alpine AS deps

RUN apk add --no-cache libc6-compat

WORKDIR /app

COPY package.json package-lock.json* ./

RUN npm ci --legacy-peer-deps

# ==========================================
# Stage 2: Builder
# ==========================================
FROM node:24-alpine AS builder

RUN apk add --no-cache openssl libc6-compat

WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production

# Flag du module boutique (proprietary). Défaut "false" → la build open-source
# masque les points d'accès. Activé via build-arg en déploiement privé.
# NEXT_PUBLIC_* doit être présent au moment du `next build` (inliné côté client).
ARG NEXT_PUBLIC_FEATURE_BOUTIQUE=false
ENV NEXT_PUBLIC_FEATURE_BOUTIQUE=$NEXT_PUBLIC_FEATURE_BOUTIQUE

# Mesure d'audience (docs/mesure-audience.md). Vides par défaut : aucune mesure,
# aucune requête sortante. Lues au `next build`, comme toute variable NEXT_PUBLIC_*.
ARG NEXT_PUBLIC_SYNALYSE_URL=
ARG NEXT_PUBLIC_SYNALYSE_CLE=
ARG NEXT_PUBLIC_SYNALYSE_CLE_ACCORD=
ENV NEXT_PUBLIC_SYNALYSE_URL=$NEXT_PUBLIC_SYNALYSE_URL
ENV NEXT_PUBLIC_SYNALYSE_CLE=$NEXT_PUBLIC_SYNALYSE_CLE
ENV NEXT_PUBLIC_SYNALYSE_CLE_ACCORD=$NEXT_PUBLIC_SYNALYSE_CLE_ACCORD

RUN npx prisma generate
# Le contrôle TypeScript du référentiel dépasse le tas V8 implicite de 2 Go.
# Ce plafond concerne le compilateur ; le builder garde ses limites Docker.
ARG GLEBA_BUILD_NODE_HEAP_MB=3072
# Exécuter le contrôle avant Turbopack : leurs mémoires ne se cumulent plus.
# Un échec de typegen ou tsc interdit la compilation de l'image. Il porte sur
# tout ce qui est livré, sans les fichiers de test (tsconfig.image.json) : avec
# eux, le contrôle dépassait 3 Go et l'image ne se construisait plus. Le
# 2026-12-28, le code livré les dépassait à lui seul : trois processus
# successifs se partagent désormais les fichiers, avec la même exigence.
RUN NODE_OPTIONS="--max-old-space-size=${GLEBA_BUILD_NODE_HEAP_MB}" node node_modules/next/dist/bin/next typegen \
    && NODE_OPTIONS="--max-old-space-size=${GLEBA_BUILD_NODE_HEAP_MB}" node scripts/verifier-types-par-lots.mjs tsconfig.image.json 3
RUN GLEBA_TYPECHECK_PREALABLE=1 NODE_OPTIONS="--max-old-space-size=${GLEBA_BUILD_NODE_HEAP_MB}" node node_modules/next/dist/bin/next build

# ==========================================
# Stage 3: Runner (Production)
# ==========================================
FROM node:24-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# OpenSSL pour Prisma (OBLIGATOIRE - ne pas retirer)
# libc6-compat nécessaire pour compatibilité binaires Prisma sur Alpine
RUN apk add --no-cache openssl libc6-compat

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Install tsx globally for running TypeScript seeds
RUN npm install -g tsx

COPY --from=builder /app/public ./public
COPY --from=builder /app/package.json ./package.json

# Le dossier des uploads (logos, bannières, photos, justificatifs) doit être
# inscriptible par l'utilisateur `nextjs`. Le volume nommé monté ici hérite de
# ces permissions à sa création.
RUN mkdir -p ./public/uploads ./storage/justificatifs ./storage/plan-fonds ./storage/registres \
    && chown -R nextjs:nodejs ./public/uploads ./storage

# Copier le build standalone
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Copier Prisma et dépendances pour les migrations/seeds (avec permissions nextjs)
COPY --from=builder --chown=nextjs:nodejs /app/prisma ./prisma
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/bcryptjs ./node_modules/bcryptjs
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/ollama ./node_modules/ollama
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/whatwg-fetch ./node_modules/whatwg-fetch

# Copier scripts et CSV enrichis
COPY --from=builder --chown=nextjs:nodejs /app/scripts ./scripts
# Règle de la reprise BL-01 (scripts/reprise-recoltes-vendues-boutique.ts) : ces
# modules (règle, verrous partagés) n'importent que les types de @prisma/client
# et se référencent par chemins relatifs.
# La règle de reprise et son script ne sont pas distribués : dans un clone
# public, le motif [e] rend cette seule source facultative (BuildKit ignore un
# motif sans correspondance). Les deux autres restent exigées. Issue #166.
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/comptabilite/recoltes-vendues.ts /app/src/lib/comptabilite/reprise-recoltes-boutiqu[e].ts /app/src/lib/comptabilite/verrou-reglements.ts ./src/lib/comptabilite/
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/stocks/verrou-commercial.ts ./src/lib/stocks/
COPY --from=builder --chown=nextjs:nodejs /app/especes_enriched.csv /app/itps_enriched.csv /app/varietes_enriched.csv ./

# DEV1 #8 — Données YAML versionnées (matrice PCA, audit-trail).
COPY --from=builder --chown=nextjs:nodejs /app/data ./data

# Script d'entrypoint
COPY --chown=nextjs:nodejs docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh

USER nextjs

EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

CMD ["./docker-entrypoint.sh"]
