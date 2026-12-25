import boto3
from celery import shared_task

from .models import Invoice

s3 = boto3.client("s3")


@shared_task
def render_invoice(invoice_id):
    invoice = Invoice.objects.get(id=invoice_id)
    body = f"Invoice {invoice.id}: {invoice.amount}"
    s3.put_object(Bucket="invoices", Key=f"{invoice.id}.txt", Body=body)
