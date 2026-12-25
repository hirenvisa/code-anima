from django.contrib.auth.decorators import login_required
from django.http import JsonResponse
from django.views.decorators.http import require_http_methods

from .models import Invoice
from .tasks import render_invoice


@require_http_methods(["POST"])
@login_required
def create_invoice(request):
    amount = request.POST.get("amount")
    if not amount:
        return JsonResponse({"error": "amount required"}, status=400)
    invoice = Invoice.objects.create(owner=request.user, amount=amount)
    render_invoice.delay(invoice.id)
    return JsonResponse({"id": invoice.id}, status=202)
