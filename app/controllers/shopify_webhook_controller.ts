import { HttpContext } from '@adonisjs/core/http'
import axios from 'axios'
import FormData from 'form-data'
import { promises as fs } from 'node:fs'
import path from 'node:path'

type NoteAttribute = { name?: string; value?: string }

type LineItem = {
  id?: number
  title?: string
  quantity?: number
  price?: string
  properties?: Array<{ name?: string; value?: string }>
}

type ShopifyOrder = {
  id: number
  name: string
  created_at?: string
  note?: string | null
  note_attributes?: NoteAttribute[]
  line_items?: LineItem[]
}

function getNoteAttr(order: ShopifyOrder, key: string): string {
  const found = (order.note_attributes || []).find((a) => a.name === key)
  return (found?.value || '').toString()
}

function toCsvRow(fields: (string | number | undefined | null)[]): string {
  const escaped = fields.map((f) => {
    const v = (f ?? '').toString()
    if (v.includes(',') || v.includes('"') || v.includes('\n')) {
      return '"' + v.replace(/"/g, '""') + '"'
    }
    return v
  })
  return escaped.join(',')
}

async function generateOrderCsv(
  order: ShopifyOrder,
  targetDir: string
): Promise<{ filePath: string; fileName: string }> {
  const headers = [
    'Year',
    'Brand/Game/Producer',
    'Language',
    'Character/Card Name',
    'Set Name',
    'Card Number',
    'Card Surface',
  ]

  console.log('[CSV] Generating CSV for order', {
    orderId: order.id,
    hasNoteAttributes: !!order.note_attributes?.length,
    hasLineItems: !!order.line_items?.length,
    lineItemsCount: order.line_items?.length || 0,
  })

  const rows: string[] = []
  rows.push(toCsvRow(headers))

  // Try Method 1: Read from note_attributes (cart-level attributes)
  const yearStr = getNoteAttr(order, 'year')
  const brandStr = getNoteAttr(order, 'manufacturer')
  const languageStr = getNoteAttr(order, 'language')
  const cardNameStr = getNoteAttr(order, 'name')
  const setNameStr = getNoteAttr(order, 'set_name')
  const cardNumberStr = getNoteAttr(order, 'card_number') || getNoteAttr(order, 'number')

  console.log('[CSV] Note attributes data', {
    year: yearStr,
    brand: brandStr,
    language: languageStr,
    cardName: cardNameStr,
    setName: setNameStr,
    cardNumber: cardNumberStr,
  })

  // If we have comma-separated note attributes, use them
  if (yearStr || brandStr || languageStr || cardNameStr || setNameStr || cardNumberStr) {
    console.log('[CSV] Using note_attributes (cart-level) data')

    // Get product title from line_items for card_surface field
    const productTitle = order.line_items?.[0]?.title || ''
    const cardSurfaceStr = productTitle || getNoteAttr(order, 'card_surface')

    // Split comma-separated values into arrays
    const years = yearStr ? yearStr.split(',').map((v) => v.trim()) : ['']
    const brands = brandStr ? brandStr.split(',').map((v) => v.trim()) : ['']
    const languages = languageStr ? languageStr.split(',').map((v) => v.trim()) : ['']
    const cardNames = cardNameStr ? cardNameStr.split(',').map((v) => v.trim()) : ['']
    const setNames = setNameStr ? setNameStr.split(',').map((v) => v.trim()) : ['']
    const cardNumbers = cardNumberStr ? cardNumberStr.split(',').map((v) => v.trim()) : ['']
    const cardSurfaces = cardSurfaceStr ? cardSurfaceStr.split(',').map((v) => v.trim()) : ['']

    // Find the maximum length to create rows for each card
    const maxLength = Math.max(
      years.length,
      brands.length,
      languages.length,
      cardNames.length,
      setNames.length,
      cardNumbers.length,
      cardSurfaces.length
    )

    console.log('[CSV] Creating rows from note_attributes', { rowCount: maxLength })

    // Create a row for each card
    for (let i = 0; i < maxLength; i++) {
      const row = [
        years[i] || years[years.length - 1] || '',
        brands[i] || brands[brands.length - 1] || '',
        languages[i] || languages[languages.length - 1] || '',
        cardNames[i] || cardNames[cardNames.length - 1] || '',
        setNames[i] || setNames[setNames.length - 1] || '',
        cardNumbers[i] || cardNumbers[cardNumbers.length - 1] || '',
        cardSurfaces[i] || cardSurfaces[cardSurfaces.length - 1] || '',
      ]
      rows.push(toCsvRow(row))
    }
  }
  // Method 2: Read from line_items properties (line item attributes)
  else if (order.line_items && order.line_items.length > 0) {
    console.log('[CSV] Using line_items properties data')

    for (const lineItem of order.line_items) {
      const props = lineItem.properties || []
      console.log('[CSV] Line item properties', {
        lineItemId: lineItem.id,
        title: lineItem.title,
        propsCount: props.length,
        props: props,
      })

      const getProp = (key: string): string => {
        const found = props.find((p) => p.name === key)
        return (found?.value || '').toString()
      }

      const year = getProp('year')
      const brand = getProp('manufacturer')
      const language = getProp('language')
      const cardName = getProp('name')
      const setName = getProp('set_name')
      const cardNumber = getProp('card_number') || getProp('number')
      const cardSurface = lineItem.title || getProp('card_surface')

      const row = [year, brand, language, cardName, setName, cardNumber, cardSurface]
      rows.push(toCsvRow(row))
    }
  }
  // Method 3: Fallback - empty row
  else {
    console.warn(
      '[CSV] No data found in note_attributes or line_items properties, creating empty row'
    )
    rows.push(toCsvRow(['', '', '', '', '', '', '']))
  }

  await fs.mkdir(targetDir, { recursive: true })
  const fileName = `order_${order.id}_card_collection.csv`
  const filePath = path.join(targetDir, fileName)
  await fs.writeFile(filePath, rows.join('\n'), 'utf8')

  console.log('[CSV] File written', { fileName, rowCount: rows.length - 1 }) // -1 for header

  return { filePath, fileName }
}

async function ensureOrderCsvMetafieldDefinition(
  adminApiUrl: string,
  headers: Record<string, string>
): Promise<void> {
  try {
    await axios.post(
      `${adminApiUrl}/admin/api/2025-07/metafield_definitions.json`,
      {
        metafield_definition: {
          name: 'Order CSV URL',
          namespace: 'exports',
          key: 'order_csv_url',
          type: 'single_line_text_field',
          owner_type: 'Order',
        },
      },
      { headers }
    )
    console.log('[webhook] metafield definition ensured')
  } catch (error: any) {
    // If it already exists, Shopify returns 422; ignore
    if (error?.response?.status !== 422) {
      console.warn(
        '[webhook] metafield definition create skipped',
        error?.response?.data || error?.message || error
      )
    }
  }
}

async function attachOrderMetafield(orderId: number, fileUrl: string): Promise<void> {
  const adminApiUrl =
    process.env.SHOPIFY_API_URL || process.env.SHOPIFY_STORE_URL || process.env.SHOPIFY_STORE_DOMAIN
  const adminToken =
    process.env.SHOPIFY_ADMIN_ACCESS_TOKEN ||
    process.env.SHOPIFY_ACCESS_TOKEN ||
    process.env.SHOPIFY_ADMIN_TOKEN
  if (!adminApiUrl || !adminToken || !fileUrl) return

  const metafield = {
    metafield: {
      namespace: 'exports',
      key: 'order_csv_url',
      value: fileUrl,
      type: 'single_line_text_field',
    },
  }

  const headers = {
    'X-Shopify-Access-Token': adminToken,
    'Content-Type': 'application/json',
  }

  try {
    const createRes = await axios.post(
      `${adminApiUrl}/admin/api/2025-07/orders/${orderId}/metafields.json`,
      metafield,
      { headers }
    )
    console.log(
      '[webhook] metafield create response',
      createRes.data?.metafield?.id || createRes.data
    )
  } catch (error: any) {
    console.warn(
      '[webhook] metafield create failed, ensuring definition then retrying',
      error?.response?.data || error?.message || error
    )
    await ensureOrderCsvMetafieldDefinition(adminApiUrl, headers)
    const retryRes = await axios.post(
      `${adminApiUrl}/admin/api/2025-07/orders/${orderId}/metafields.json`,
      metafield,
      { headers }
    )
    console.log(
      '[webhook] metafield create retry response',
      retryRes.data?.metafield?.id || retryRes.data
    )
  }

  // Fetch back to verify presence and log value
  try {
    const getRes = await axios.get(
      `${adminApiUrl}/admin/api/2025-07/orders/${orderId}/metafields.json`,
      { headers }
    )
    const found = (getRes.data?.metafields || []).find(
      (m: any) => m.namespace === 'exports' && m.key === 'order_csv_url'
    )
    console.log('[webhook] metafield verify', found?.value || 'not found')
  } catch (e: any) {
    console.warn('[webhook] metafield verify failed', e?.response?.data || e?.message || e)
  }
}

export default class ShopifyWebhookController {
  async orderPaid({ request, response }: HttpContext) {
    try {
      const order = request.body() as ShopifyOrder
      console.log('[webhook] order paid received', { orderId: order?.id, name: order?.name })

      // Verify this is a paid order
      if (!order || !order.id) {
        return response.badRequest({ code: 400, message: 'Invalid order data' })
      }

      // Check if CSV was already generated for this order (prevent duplicate processing)
      const adminApiUrl =
        process.env.SHOPIFY_API_URL ||
        process.env.SHOPIFY_STORE_URL ||
        process.env.SHOPIFY_STORE_DOMAIN
      const adminToken =
        process.env.SHOPIFY_ADMIN_ACCESS_TOKEN ||
        process.env.SHOPIFY_ACCESS_TOKEN ||
        process.env.SHOPIFY_ADMIN_TOKEN

      if (!adminApiUrl || !adminToken) {
        throw new Error('Missing admin API configuration')
      }

      try {
        // First check: Look for existing metafields
        const checkRes = await axios.get(
          `${adminApiUrl}/admin/api/2025-07/orders/${order.id}/metafields.json`,
          { headers: { 'X-Shopify-Access-Token': adminToken } }
        )
        const existingMetafield = (checkRes.data?.metafields || []).find(
          (m: any) =>
            (m.namespace === 'exports' && m.key === 'order_csv_file') ||
            (m.namespace === 'exports' && m.key === 'order_csv_url') ||
            (m.namespace === 'exports' && m.key === 'processing_lock')
        )
        if (existingMetafield) {
          console.log('[webhook] CSV already processed for this order, skipping', {
            orderId: order.id,
            metafieldId: existingMetafield.id,
            metafieldKey: existingMetafield.key,
          })
          return response.ok({
            code: 200,
            message: 'CSV already generated for this order',
            skipped: true,
          })
        }

        // Second check: Look for the tag
        const orderRes = await axios.get(
          `${adminApiUrl}/admin/api/2025-07/orders/${order.id}.json`,
          { headers: { 'X-Shopify-Access-Token': adminToken } }
        )
        const orderTags = orderRes.data?.order?.tags || ''
        if (orderTags.includes('csv-export-available') || orderTags.includes('csv-processing')) {
          console.log('[webhook] CSV already processed (tag found), skipping', {
            orderId: order.id,
            tags: orderTags,
          })
          return response.ok({
            code: 200,
            message: 'CSV already generated for this order',
            skipped: true,
          })
        }

        // Immediately set a processing lock to prevent race conditions
        console.log('[webhook] setting processing lock')
        const currentTags = orderTags
        const lockTags = currentTags ? `${currentTags}, csv-processing` : 'csv-processing'

        await axios.put(
          `${adminApiUrl}/admin/api/2025-07/orders/${order.id}.json`,
          {
            order: {
              id: order.id,
              tags: lockTags,
            },
          },
          {
            headers: { 'X-Shopify-Access-Token': adminToken, 'Content-Type': 'application/json' },
          }
        )
        console.log('[webhook] processing lock set', { tags: lockTags })
      } catch (checkError: any) {
        console.warn('[webhook] metafield check failed, continuing', {
          error: checkError?.response?.data || checkError?.message,
        })
      }

      const baseDir = path.join(process.cwd(), 'order_csv_exports')
      const { filePath, fileName } = await generateOrderCsv(order, baseDir)
      console.log('[webhook] csv written', { fileName, filePath })

      // Upload CSV to Shopify Files
      console.log('[webhook] starting file upload', {
        adminApiUrl: adminApiUrl ? 'set' : 'missing',
        adminToken: adminToken ? 'set' : 'missing',
        fileName,
      })

      const gHeaders = {
        'X-Shopify-Access-Token': adminToken,
        'Content-Type': 'application/json',
      }

      // 1) stagedUploadsCreate
      console.log('[webhook] step 1: stagedUploadsCreate')
      const stagedRes = await axios.post(
        `${adminApiUrl}/admin/api/2025-07/graphql.json`,
        {
          query: `mutation stagedUploadsCreate($input: [StagedUploadInput!]!) {\n            stagedUploadsCreate(input: $input) {\n              stagedTargets { url resourceUrl parameters { name value } }\n              userErrors { field message }\n            }\n          }`,
          variables: {
            input: [
              {
                resource: 'FILE',
                filename: fileName,
                mimeType: 'text/csv',
                httpMethod: 'POST',
              },
            ],
          },
        },
        { headers: gHeaders }
      )

      console.log('[webhook] stagedUploadsCreate response', {
        hasStagedTargets: !!stagedRes.data?.data?.stagedUploadsCreate?.stagedTargets,
        userErrors: stagedRes.data?.data?.stagedUploadsCreate?.userErrors,
      })

      const stagedTarget = stagedRes.data?.data?.stagedUploadsCreate?.stagedTargets?.[0]
      if (!stagedTarget?.url) {
        console.error('[webhook] stagedUploadsCreate failed', stagedRes.data)
        throw new Error('stagedUploadsCreate failed')
      }

      console.log('[webhook] step 2: uploading to S3', {
        url: stagedTarget.url ? 'present' : 'missing',
        resourceUrl: stagedTarget.resourceUrl ? 'present' : 'missing',
        paramCount: stagedTarget.parameters?.length || 0,
      })

      // 2) Upload to staged S3 URL
      const form = new FormData()
      for (const p of stagedTarget.parameters || []) form.append(p.name, p.value)
      const fileBuffer = await fs.readFile(filePath)
      form.append('file', fileBuffer, { filename: fileName, contentType: 'text/csv' })

      const uploadRes = await axios.post(stagedTarget.url, form, { headers: form.getHeaders() })
      console.log('[webhook] S3 upload completed', { status: uploadRes.status })

      // 3) fileCreate
      console.log('[webhook] step 3: fileCreate')
      const resourceUrl = stagedTarget.resourceUrl
      const fileCreateRes = await axios.post(
        `${adminApiUrl}/admin/api/2025-07/graphql.json`,
        {
          query: `mutation fileCreate($files: [FileCreateInput!]!) {\n            fileCreate(files: $files) {\n              files { __typename ... on GenericFile { id url } }\n              userErrors { field message }\n            }\n          }`,
          variables: {
            files: [
              {
                originalSource: resourceUrl,
                contentType: 'FILE',
                filename: fileName,
              },
            ],
          },
        },
        { headers: gHeaders }
      )

      console.log('[webhook] fileCreate response', {
        hasFiles: !!fileCreateRes.data?.data?.fileCreate?.files,
        userErrors: fileCreateRes.data?.data?.fileCreate?.userErrors,
      })

      const genericFile = fileCreateRes.data?.data?.fileCreate?.files?.[0]
      const fileId = genericFile?.id
      const fileUrlCdn = genericFile?.url
      console.log('[webhook] file uploaded successfully', { fileId, fileUrlCdn })

      // Get the actual Shopify CDN URL for the file (declare outside if block)
      let downloadLink = ''

      // Also attach file directly to order and as metafield
      if (fileId) {
        console.log('[webhook] attaching file to order', { orderId: order.id, fileId })

        // 1) Attach file directly to order using orderFilesCreate
        const orderFilesRes = await axios.post(
          `${adminApiUrl}/admin/api/2025-07/graphql.json`,
          {
            query: `mutation orderFilesCreate($orderId: ID!, $files: [OrderFileInput!]!) {\n              orderFilesCreate(orderId: $orderId, files: $files) {\n                order { id }\n                orderFiles { id }\n                userErrors { field message }\n              }\n            }`,
            variables: {
              orderId: `gid://shopify/Order/${order.id}`,
              files: [
                {
                  fileId: fileId,
                },
              ],
            },
          },
          { headers: gHeaders }
        )

        console.log('[webhook] orderFilesCreate response', {
          hasOrderFiles: !!orderFilesRes.data?.data?.orderFilesCreate?.orderFiles,
          userErrors: orderFilesRes.data?.data?.orderFilesCreate?.userErrors,
          orderFile: orderFilesRes.data?.data?.orderFilesCreate?.orderFiles?.[0],
          errors: orderFilesRes.data?.errors,
          fullResponse: orderFilesRes.data,
        })

        // Try alternative approaches to make file visible in order
        console.log('[webhook] trying alternative approaches to attach file to order')

        // Files need time to process, so we'll retry with delays
        const maxRetries = 5
        const retryDelay = 2000 // 2 seconds

        for (let attempt = 1; attempt <= maxRetries; attempt++) {
          console.log(`[webhook] attempting to get CDN URL (attempt ${attempt}/${maxRetries})`)

          try {
            // Use the node query which returns the file details directly
            const fileDetailsRes = await axios.post(
              `${adminApiUrl}/admin/api/2025-07/graphql.json`,
              {
                query: `query getFile($id: ID!) {
                  node(id: $id) {
                    ... on GenericFile {
                      id
                      url
                      fileStatus
                    }
                  }
                }`,
                variables: { id: fileId },
              },
              { headers: gHeaders }
            )

            console.log('[webhook] node query response', {
              attempt,
              response: JSON.stringify(fileDetailsRes.data, null, 2),
            })

            const nodeData = fileDetailsRes.data?.data?.node
            if (nodeData?.url) {
              downloadLink = nodeData.url
              console.log('[webhook] CDN URL retrieved successfully', {
                downloadLink,
                fileStatus: nodeData.fileStatus,
                attempt,
              })
              break
            } else if (nodeData?.fileStatus === 'PROCESSING') {
              console.log('[webhook] file still processing, will retry...', { attempt })
            } else {
              console.warn('[webhook] unexpected node response', { nodeData, attempt })
            }
          } catch (queryError: any) {
            console.warn('[webhook] node query failed', {
              attempt,
              error: queryError?.response?.data || queryError?.message,
            })
          }

          // Wait before next retry (except on last attempt)
          if (attempt < maxRetries && !downloadLink) {
            console.log(`[webhook] waiting ${retryDelay}ms before retry...`)
            await new Promise((resolve) => setTimeout(resolve, retryDelay))
          }
        }

        if (!downloadLink) {
          console.error('[webhook] failed to get CDN URL after all retries, using fallback')
          const apiBase =
            process.env.PUBLIC_API_BASE_URL || process.env.API_BASE_URL || process.env.APP_URL || ''
          downloadLink = apiBase
            ? `${apiBase}/api/v1/orders/${order.id}/csv`
            : `/api/v1/orders/${order.id}/csv`
        }

        // Attach text metafield with the CDN URL
        console.log('[webhook] attaching text metafield with CDN URL', {
          orderId: order.id,
          fileUrl: downloadLink,
        })
        await attachOrderMetafield(order.id, downloadLink)
        console.log('[webhook] text metafield attached', {
          orderId: order.id,
          fileUrl: downloadLink,
        })

        // Try 1: Add file link to order note with Shopify CDN URL
        try {
          const noteText = `CSV Export Available

Download Link:
${downloadLink}

Copy the link above and paste it in your browser to download the CSV file.`

          const noteRes = await axios.put(
            `${adminApiUrl}/admin/api/2025-07/orders/${order.id}.json`,
            {
              order: {
                id: order.id,
                note: noteText,
              },
            },
            {
              headers: { 'X-Shopify-Access-Token': adminToken, 'Content-Type': 'application/json' },
            }
          )
          console.log('[webhook] order note updated with Shopify CDN link', {
            status: noteRes.status,
            cdnLink: downloadLink,
          })
        } catch (noteError: any) {
          console.warn('[webhook] order note update failed', {
            status: noteError?.response?.status,
            error: noteError?.response?.data || noteError?.message,
          })
        }

        // Try 2: Use older API version for attachments
        try {
          console.log('[webhook] trying 2023-10 API for attachments')
          const formData = new FormData()
          formData.append('attachment[filename]', fileName)
          formData.append('attachment[content_type]', 'text/csv')
          formData.append('attachment[file]', fileBuffer, fileName)

          const oldApiRes = await axios.post(
            `${adminApiUrl}/admin/api/2023-10/orders/${order.id}/attachments.json`,
            formData,
            {
              headers: {
                'X-Shopify-Access-Token': adminToken,
                ...formData.getHeaders(),
              },
            }
          )
          console.log('[webhook] older API attachment response', {
            status: oldApiRes.status,
            attachmentId: oldApiRes.data?.attachment?.id,
          })
        } catch (oldApiError: any) {
          console.warn('[webhook] older API attachment failed', {
            status: oldApiError?.response?.status,
            error: oldApiError?.response?.data || oldApiError?.message,
          })
        }

        // Try 3: Add order tags to make it searchable
        try {
          console.log('[webhook] adding CSV export tag to order')
          const tagRes = await axios.put(
            `${adminApiUrl}/admin/api/2025-07/orders/${order.id}.json`,
            {
              order: {
                id: order.id,
                tags: 'csv-export-available',
              },
            },
            {
              headers: { 'X-Shopify-Access-Token': adminToken, 'Content-Type': 'application/json' },
            }
          )
          console.log('[webhook] order tagged with CSV export', {
            status: tagRes.status,
          })
        } catch (tagError: any) {
          console.warn('[webhook] order tagging failed', {
            status: tagError?.response?.status,
            error: tagError?.response?.data || tagError?.message,
          })
        }

        // Try 4: Create a draft order with file link (alternative approach)
        try {
          console.log('[webhook] creating draft order with file reference')
          const draftRes = await axios.post(
            `${adminApiUrl}/admin/api/2025-07/draft_orders.json`,
            {
              draft_order: {
                note: `CSV Export for Order #${order.name}: ${downloadLink}`,
                tags: 'csv-export',
                line_items: [
                  {
                    title: 'CSV Export File',
                    price: '0.00',
                    quantity: 1,
                    requires_shipping: false,
                  },
                ],
              },
            },
            {
              headers: { 'X-Shopify-Access-Token': adminToken, 'Content-Type': 'application/json' },
            }
          )
          console.log('[webhook] draft order created with file link', {
            status: draftRes.status,
            draftOrderId: draftRes.data?.draft_order?.id,
          })
        } catch (draftError: any) {
          console.warn('[webhook] draft order creation failed', {
            status: draftError?.response?.status,
            error: draftError?.response?.data || draftError?.message,
          })
        }

        // 2) Also keep the metafield for reference
        console.log('[webhook] attaching file_reference metafield', { orderId: order.id, fileId })
        const metafieldsSetRes = await axios.post(
          `${adminApiUrl}/admin/api/2025-07/graphql.json`,
          {
            query: `mutation metafieldsSet($metafields: [MetafieldsSetInput!]!) {\n              metafieldsSet(metafields: $metafields) {\n                metafields { id key namespace type }\n                userErrors { field message }\n              }\n            }`,
            variables: {
              metafields: [
                {
                  ownerId: `gid://shopify/Order/${order.id}`,
                  namespace: 'exports',
                  key: 'order_csv_file',
                  type: 'file_reference',
                  value: fileId,
                },
              ],
            },
          },
          { headers: gHeaders }
        )

        console.log('[webhook] metafieldsSet response', {
          hasMetafields: !!metafieldsSetRes.data?.data?.metafieldsSet?.metafields,
          userErrors: metafieldsSetRes.data?.data?.metafieldsSet?.userErrors,
          metafield: metafieldsSetRes.data?.data?.metafieldsSet?.metafields?.[0],
        })
      } else {
        console.warn('[webhook] no fileId available, skipping file attachment')
      }

      // Replace processing lock with completed tag
      try {
        console.log('[webhook] replacing processing lock with completed tag')
        const currentOrderRes = await axios.get(
          `${adminApiUrl}/admin/api/2025-07/orders/${order.id}.json`,
          { headers: { 'X-Shopify-Access-Token': adminToken } }
        )
        const currentTags = currentOrderRes.data?.order?.tags || ''

        // Remove csv-processing and add csv-export-available
        const tagsArray = currentTags.split(',').map((t: string) => t.trim())
        const filteredTags = tagsArray.filter((t: string) => t !== 'csv-processing')
        if (!filteredTags.includes('csv-export-available')) {
          filteredTags.push('csv-export-available')
        }
        const newTags = filteredTags.join(', ')

        await axios.put(
          `${adminApiUrl}/admin/api/2025-07/orders/${order.id}.json`,
          {
            order: {
              id: order.id,
              tags: newTags,
            },
          },
          {
            headers: { 'X-Shopify-Access-Token': adminToken, 'Content-Type': 'application/json' },
          }
        )
        console.log('[webhook] order marked as completed', { oldTags: currentTags, newTags })
      } catch (tagError: any) {
        console.warn('[webhook] failed to mark order as completed', {
          error: tagError?.response?.data || tagError?.message,
        })
      }

      console.log('[webhook] completed successfully', {
        orderId: order.id,
        textMetafield: downloadLink,
        fileMetafield: fileId ? 'attached' : 'skipped',
      })

      return response.ok({
        code: 200,
        message: 'CSV generated and link attached',
        url: downloadLink,
      })
    } catch (error: any) {
      console.error('[webhook] processing failed', {
        error: error?.message || error,
        stack: error?.stack,
      })
      return response.internalServerError({
        code: 500,
        message: 'Webhook processing failed',
        error: error?.message || error,
      })
    }
  }
}
