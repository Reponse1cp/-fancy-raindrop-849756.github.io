import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import Replicate from "replicate"

const replicate = new Replicate({
  auth: process.env.REPLICATE_API_TOKEN,
})

const MAX_FREE_IMAGES = parseInt(process.env.MAX_FREE_IMAGES || "5")

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions)

    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      )
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email }
    })

    if (!user) {
      return NextResponse.json(
        { error: "User not found" },
        { status: 404 }
      )
    }

    // Check usage limits for free users
    if (!user.isPremium && user.imagesGenerated >= MAX_FREE_IMAGES) {
      return NextResponse.json(
        { error: `Free tier limit reached. You can generate up to ${MAX_FREE_IMAGES} images.` },
        { status: 403 }
      )
    }

    const { prompt } = await req.json()

    if (!prompt) {
      return NextResponse.json(
        { error: "Prompt is required" },
        { status: 400 }
      )
    }

    // Create generation record
    const generation = await prisma.generation.create({
      data: {
        userId: user.id,
        type: "image",
        prompt,
        status: "processing"
      }
    })

    // Generate image using Replicate (Stable Diffusion)
    const output = await replicate.run(
      "stability-ai/sdxl:39ed52f2a78e934b3ba6e2a89f5b1c712de7dfea535525255b1aa35c5565e08b",
      {
        input: {
          prompt,
          width: 1024,
          height: 1024,
          num_outputs: 1,
        }
      }
    ) as string[]

    const imageUrl = output[0]

    // Update generation record and user count
    await prisma.$transaction([
      prisma.generation.update({
        where: { id: generation.id },
        data: {
          result: imageUrl,
          status: "completed"
        }
      }),
      prisma.user.update({
        where: { id: user.id },
        data: {
          imagesGenerated: user.imagesGenerated + 1
        }
      })
    ])

    return NextResponse.json({
      id: generation.id,
      imageUrl,
      remaining: user.isPremium ? "unlimited" : MAX_FREE_IMAGES - user.imagesGenerated - 1
    })
  } catch (error) {
    console.error("Image generation error:", error)
    return NextResponse.json(
      { error: "Failed to generate image" },
      { status: 500 }
    )
  }
}
