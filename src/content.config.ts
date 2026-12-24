import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
const label = z.string().trim().min(1);
export const collections = {
  articles: defineCollection({
    loader: glob({ base: "./src/content/articles", pattern: "**/*.{md,mdx}" }),
    schema: z
      .object({
        title: label,
        description: label,
        lang: z
          .string()
          .trim()
          .regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/)
          .default("en"),
        publishedAt: z.coerce.date(),
        updatedAt: z.coerce.date().optional(),
        category: label,
        subcategory: label.optional(),
        tags: z.array(label).default([]),
        references: z.array(z.object({
          text: label,
          url: z.string().trim().pipe(z.url()).refine(
            (url) => /^https?:\/\//i.test(url),
            "Reference URL must use http or https",
          ).optional(),
        })).default([]),
        series: z
          .string()
          .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
          .optional(),
        seriesOrder: z.number().int().positive().optional(),
        draft: z.boolean().default(false),
        featured: z.boolean().default(false),
        sample: z.boolean().default(false),
        cover: z
          .object({ src: label, alt: label, caption: label.optional() })
          .optional(),
      })
      .refine(
        (d) => !!d.series === !!d.seriesOrder,
        "Provide series and seriesOrder together",
      ),
  }),
};
