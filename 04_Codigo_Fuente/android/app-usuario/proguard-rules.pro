# Reglas de R8 de la app de usuarios.
-keepattributes *Annotation*, InnerClasses
-keep,includedescriptorclasses class co.appbus.**$$serializer { *; }
-keepclassmembers class co.appbus.** { *** Companion; }
