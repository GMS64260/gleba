/**
 * API Routes Admin - Utilisateurs
 * GET /api/admin/users - Liste des utilisateurs
 * POST /api/admin/users - Creer un utilisateur
 */

import { WHERE_RECOLTE_SAISIE } from "@/lib/recolte/lignee"
import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAdminApi, hashPassword } from "@/lib/auth-utils"
import { createSampleDataForUser } from "@/lib/user-sample-data"
import { COMMUNAUTE_USER_ID } from "@/lib/account-lifecycle"

// GET /api/admin/users
export async function GET() {
  const { error } = await requireAdminApi()
  if (error) return error

  try {
    const users = await prisma.user.findMany({
      // Exclut le compte système sentinelle « Communauté Gleba » (non connectable,
      // reprend les entrées de référentiel partagées des comptes supprimés).
      where: { id: { not: COMMUNAUTE_USER_ID } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        active: true,
        emailVerified: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            cultures: true,
            planches: true,
            // Récoltes saisies : les parts d'un lot scindé ne comptent pas.
            recoltes: { where: WHERE_RECOLTE_SAISIE },
          },
        },
      },
    })

    return NextResponse.json(users)
  } catch (error) {
    console.error("GET /api/admin/users error:", error)
    return NextResponse.json(
      { error: "Erreur lors de la récupération des utilisateurs" },
      { status: 500 }
    )
  }
}

// POST /api/admin/users
export async function POST(request: NextRequest) {
  const { error } = await requireAdminApi()
  if (error) return error

  try {
    const body = await request.json()
    const { password, name, role, active, createSampleData = true } = body
    // Même forme que la connexion et l'inscription, qui cherchent l'adresse en
    // minuscules : « U37@… » créé tel quel ne pouvait jamais se connecter (D318).
    const email = typeof body.email === "string" ? body.email.toLowerCase().trim() : ""

    // Validation
    if (!email || !password) {
      return NextResponse.json(
        { error: "Email et mot de passe requis" },
        { status: 400 }
      )
    }

    if (typeof password !== "string" || password.length < 12) {
      return NextResponse.json(
        { error: "Le mot de passe doit contenir au moins 12 caractères" },
        { status: 400 }
      )
    }

    // Verifier si l'email existe deja
    const existing = await prisma.user.findUnique({
      where: { email },
    })

    if (existing) {
      return NextResponse.json(
        { error: "Un utilisateur avec cet email existe déjà" },
        { status: 409 }
      )
    }

    // Hash du mot de passe
    const hashedPassword = await hashPassword(password)

    // Creation
    //
    // Issue #32 (Siruv, 2026-08-26) : sans `emailVerified`, le compte naissait
    // « non vérifié », SANS jeton de vérification et SANS email envoyé (à la
    // différence de /api/auth/register). `authorize()` refusait alors la
    // connexion, et rien ne pouvait débloquer le compte — pas de jeton à
    // renvoyer, et sur une instance sans SMTP même le renvoi est impossible.
    // Un administrateur qui crée un compte de ses mains atteste l'adresse :
    // c'est exactement le rôle que la vérification par email joue pour une
    // inscription publique. Le compte est donc utilisable immédiatement.
    const user = await prisma.user.create({
      data: {
        email,
        password: hashedPassword,
        name: name || null,
        role: role || "USER",
        active: active !== false,
        emailVerified: true,
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        active: true,
        emailVerified: true,
        createdAt: true,
      },
    })

    // Créer les données d'exemple pour le nouvel utilisateur si demandé
    if (createSampleData !== false) {
      try {
        await createSampleDataForUser(user.id)
      } catch (sampleError) {
        console.error("Erreur création données exemple:", sampleError)
        // On ne bloque pas la création de l'utilisateur si les données exemple échouent
      }
    }

    return NextResponse.json(user, { status: 201 })
  } catch (error) {
    console.error("POST /api/admin/users error:", error)
    return NextResponse.json(
      { error: "Erreur lors de la création de l'utilisateur" },
      { status: 500 }
    )
  }
}
