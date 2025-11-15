import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import Replicate from "replicate"

const replicate = new Replicate({
  auth: process.env.REPLICATE_API_TOKEN,
})

const MAX_FREE_VIDEOS = parseInt(process.env.MAX_FREE_VIDEOS || "1")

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
    if (!user.isPremium && user.videosGenerated >= MAX_FREE_VIDEOS) {
      return NextResponse.json(
        { error: `Free tier limit reached. You can generate up to ${MAX_FREE_VIDEOS} video(s).` },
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
        type: "video",
        prompt,
        status: "processing"
      }
    })

    // Generate video using Replicate (Zeroscope v2)
    const output = await replicate.run(
      "anotherjesse/zeroscope-v2-xl:9f747673945c62801b13b84701c783929c0ee784e4748ec062204894dda1a351",
      {
        input: {
          prompt,
          num_frames: 24,
          num_inference_steps: 50,
        }
      }
    ) as string

    // Update generation record and user count
    await prisma.$transaction([
      prisma.generation.update({
        where: { id: generation.id },
        data: {
          result: output,
          status: "completed"
        }
      }),
      prisma.user.update({
        where: { id: user.id },
        data: {
          videosGenerated: user.videosGenerated + 1
        }
      })
    ])

    return NextResponse.json({
      id: generation.id,
      videoUrl: output,
      remaining: user.isPremium ? "unlimited" : MAX_FREE_VIDEOS - user.videosGenerated - 1
    })
  } catch (error) {
    console.error("Video generation error:", error)
    return NextResponse.json(
      { error: "Failed to generate video" },
      { status: 500 }
    )
  }
}
