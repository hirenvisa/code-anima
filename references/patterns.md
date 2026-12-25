# Infrastructure detection

`kit/patterns.mjs` is the source of truth; this page explains it. The match is textual, on
callee names, first arguments and decorators. It is a hint for the semantic pass, which can
overrule it.

| Role | Examples |
|---|---|
| http_entry | `app.post('/x', ...)`, `@Get()`, `@app.route`, `@GetMapping`, Go gRPC methods taking `*pb.` |
| queue_sub | `@KafkaListener`, `@shared_task`, `channel.consume` |
| scheduler | `@Cron`, `@Scheduled`, `cron.schedule` |
| auth | `jwt.verify`, `@UseGuards`, `@login_required`, `@PreAuthorize` |
| cache_read / cache_write | `redis.get`, `redis.setEx`, `rdb.Set` |
| queue_pub | `producer.send`, `task.delay`, `channel.sendToQueue` |
| storage | `s3.put_object`, `bucket.upload`, `fs.writeFile` |
| db_write / db_read | `repository.save`, `Model.objects.get`, `pool.query('SELECT ...')` |
| external_api | `fetch`, `axios.post`, `requests.get` |

Generic verbs (`get`, `find`, `create`) count only with a telling receiver (`repository`, `db`,
`pool`, `objects`...), so `map.get()` is ignored. Code using unusual names will be missed here.
