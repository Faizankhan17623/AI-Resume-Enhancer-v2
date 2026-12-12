// Recruiter self-signup application schemas sir — see User.recruiterApplication

const { z } = require('zod')
const { companySize } = require('./Shared')

// every field here is required sir — the Admin's approval judgment call (see
// approveRecruiterApplication) depends on having company name, website, size, location, and
// hiring needs up front, not a half-filled request
const recruiterApplicationSchema = z.object({
    companyName: z.string({ error: 'Company name is required' }).trim().min(1, 'Company name is required').max(150),
    companyWebsite: z.string({ error: 'Company website is required' }).trim().min(1, 'Company website is required').max(300)
        .refine((v) => /^https?:\/\/.+\..+/i.test(v), 'Please enter a valid website URL (e.g. https://example.com)'),
    companySize,
    location: z.string({ error: 'Location is required' }).trim().min(1, 'Location is required').max(150),
    hiringNeeds: z.string({ error: 'Please tell us your hiring needs' }).trim().min(1, 'Please tell us your hiring needs').max(2000),
})

const rejectRecruiterApplicationSchema = z.object({
    reason: z.string().trim().max(500).optional(),
})

const dateOnly = z.string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD for dates')
    .refine((value) => {
        const parsed = new Date(`${value}T00:00:00.000Z`)
        return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    }, 'Enter a valid date')

const recruiterApplicationsExportQuerySchema = z.object({
    startDate: dateOnly.optional(),
    endDate: dateOnly.optional(),
}).superRefine(({ startDate, endDate }, context) => {
    if (Boolean(startDate) !== Boolean(endDate)) {
        context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [startDate ? 'endDate' : 'startDate'],
            message: 'Both start and end dates are required for a date range',
        })
        return
    }
    if (!startDate || !endDate) return

    const start = Date.parse(`${startDate}T00:00:00.000Z`)
    const end = Date.parse(`${endDate}T00:00:00.000Z`)
    if (end < start) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ['endDate'], message: 'End date must be on or after start date' })
    } else if (end - start > 27 * 24 * 60 * 60 * 1000) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ['endDate'], message: 'Date range cannot exceed 28 days' })
    }
})

module.exports = {
    recruiterApplicationSchema,
    rejectRecruiterApplicationSchema,
    recruiterApplicationsExportQuerySchema,
}
