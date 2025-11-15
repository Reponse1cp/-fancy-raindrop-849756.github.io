import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"

const MAX_FREE_IMAGES = parseInt(process.env.MAX_FREE_IMAGES || "5")
const MAX_FREE_VIDEOS = parseInt(process.env.MAX_FREE_VIDEOS || "1")

export async function GET() {
  try {
    const session = await getServerSession(authOptions)

    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      )
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: {
        generations: {
          orderBy: {
            createdAt: 'desc'
          },
          take: 10
        }
      }
    })

    if (!user) {
      return NextResponse.json(
        { error: "User not found" },
        { status: 404 }
      )
    }

    return NextResponse.json({
      imagesGenerated: user.imagesGenerated,
      videosGenerated: user.videosGenerated,
      isPremium: user.isPremium,
      imagesRemaining: user.isPremium ? "unlimited" : Math.max(0, MAX_FREE_IMAGES - user.imagesGenerated),
      videosRemaining: user.isPremium ? "unlimited" : Math.max(0, MAX_FREE_VIDEOS - user.videosGenerated),
      recentGenerations: user.generations
    })
  } catch (error) {
    console.error("Usage fetch error:", error)
    return NextResponse.json(
      { error: "Failed to fetch usage" },
      { status: 500 }
    )
  }
}
