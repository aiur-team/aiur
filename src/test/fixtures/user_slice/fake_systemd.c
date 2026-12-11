#include <stdio.h>
#include <stdlib.h>

static char object;

int sd_bus_open_user(void **bus) { *bus = &object; return 0; }
int sd_bus_message_new_method_call(void *bus, void **message, const char *dest, const char *path, const char *interface, const char *method) {
  (void)bus; (void)dest; (void)path; (void)interface;
  FILE *log = fopen(getenv("SLICE_TEST_LOG"), "a");
  if (!log) return -1;
  fprintf(log, "%s\n", method);
  fclose(log);
  *message = &object;
  return 0;
}
int sd_bus_message_append_basic(void *message, char type, const void *value) { (void)message; (void)type; (void)value; return 0; }
int sd_bus_message_open_container(void *message, char type, const char *signature) { (void)message; (void)type; (void)signature; return 0; }
int sd_bus_message_close_container(void *message) { (void)message; return 0; }
int sd_bus_call(void *bus, void *message, unsigned long long timeout, void *error, void **reply) {
  (void)bus; (void)message; (void)timeout; (void)error; *reply = NULL; return 0;
}
void *sd_bus_unref(void *bus) { (void)bus; return NULL; }
void *sd_bus_message_unref(void *message) { (void)message; return NULL; }
