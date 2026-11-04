import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { generateInvoicePdf } from '@/lib/pdf/generate';
import { generateQuotePdf } from '@/lib/pdf/generate-quote';
import { generateSettlementPdf } from '@/lib/pdf/generate-settlement';
import { generateOrderPdf, loadOrderPdfInput } from '@/lib/pdf/generate-order';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');

  if (!id) {
    return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  }

  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll(cookiesToSet: { name: string; value: string; options?: Record<string, unknown> }[]) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options as Parameters<typeof cookieStore.set>[2])
            );
          } catch {}
        },
      },
    }
  );

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    console.log('[pdf] generating for document', id, 'user', user.id);
    // Typ dokumentu (přes RLS jako dosud); nenalezený dokument vyhodí chybu v generátoru níže.
    const { data: doc } = await supabase
      .from('documents')
      .select('number, type')
      .eq('id', id)
      .single();

    let buffer: Buffer;
    const extraHeaders: Record<string, string> = {};
    if (doc?.type === 'objednavka') {
      const { pdf, missing } = await generateOrderPdf(await loadOrderPdfInput(supabase, id));
      buffer = pdf;
      if (missing.length > 0) extraHeaders['X-Terms-Missing'] = missing.join(',');
    } else if (doc?.type === 'nabidka') {
      buffer = await generateQuotePdf(supabase, id);
    } else if (doc?.type === 'vyuctovani') {
      buffer = await generateSettlementPdf(supabase, id);
    } else {
      buffer = await generateInvoicePdf(supabase, id);
    }
    console.log('[pdf] rendered successfully, size:', buffer.length);

    const typeLabel = doc?.type === 'faktura' ? 'Faktura' : doc?.type === 'nabidka' ? 'Nabidka' : doc?.type === 'vyuctovani' ? 'Vyuctovani' : 'Objednavka';
    const filename = `${typeLabel}-${(doc?.number ?? id).replace(/[^a-zA-Z0-9-]/g, '_')}.pdf`;

    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': String(buffer.length),
        'Cache-Control': 'no-store',
        ...extraHeaders,
      },
    });
  } catch (err) {
    console.error('[pdf] render error:', err);
    return NextResponse.json(
      {
        error: 'PDF generation failed',
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 500 }
    );
  }
}
