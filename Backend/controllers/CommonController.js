const mongoose = require("mongoose");
const User = require("../models/User");
const TherapistAssignment = require("../models/TherapistAssignment");
const Service = require("../models/Service");
const normalizeCnic = (v = "") => {
  const d = String(v).replace(/\D/g, "");
  return d.length === 13 ? `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}` : null;
};

exports.getUsersByRole = async (req, res) => {
  try {
    const { role, search = "", child, therapistId } = req.query;

    const allowedRoles = ["Therapist", "Child"];
    if (role && !allowedRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Invalid role. Use Therapist or Child.",
      });
    }

    const filter = role
                  ? { role, isActive: true }
                  : {
                      role: { $in: allowedRoles },
                      isActive: true,
                    };

    if (role === "Therapist" && child) {
      const assignments = await TherapistAssignment.find({
        childIds: child,
      }).select("therapistId");

      const assignedTherapistIds = assignments.map(
        (a) => a.therapistId
      );

      if (assignedTherapistIds.length === 0) {
        return res.status(200).json({
          success: true,
          count: 0,
          data: [],
        });
      }

      filter._id = { $in: assignedTherapistIds };
    }

    if (search.trim()) {
      filter.fullName = {
        $regex: search.trim(),
        $options: "i",
      };
    }
    if (role === "Therapist" && therapistId) {
      const therapist = await User.findOne({
        _id: therapistId,
        role: "Therapist",
        isActive: true,
      }, {
        _id: 1,
        fullName: 1,
        role: 1,
        profileImage:1,
      }).lean();

      if (!therapist) {
        return res.status(200).json({
          success: true,
          count: 0,
          data: [],
        });
      }

      const assignments = await TherapistAssignment.find({
        therapistId: therapist._id,
        specialty: { $exists: true, $ne: "" },
      }).select("specialty").lean();

      const speciality = [...new Set(assignments.map((a) => String(a.specialty || "").trim()).filter(Boolean))];
      const validSvcIds = speciality.filter((id) => mongoose.isValidObjectId(id));
      const labelSpecs = speciality.filter((id) => !mongoose.isValidObjectId(id));
      const orConds = [];
      if (validSvcIds.length) orConds.push({ _id: { $in: validSvcIds } });
      if (labelSpecs.length) {
        orConds.push({
          label: {
            $in: labelSpecs.map(
              (lbl) => new RegExp(`^${lbl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i")
            ),
          },
        });
      }
      const multiSvcs = orConds.length
        ? await Service.find({
            isActive: { $ne: false },
            allowMultipleChildren: true,
            $or: orConds,
          })
            .select("_id label")
            .lean()
        : [];

      return res.status(200).json({
        success: true,
        count: 1,
        data: [{
          ...therapist,
          speciality,
          allowMultipleChildren: multiSvcs.length > 0,
          multiChildServiceIds: multiSvcs.map((s) => String(s._id)),
        }],
      });
    }
    const users = await User.find(
      filter,
      {
        _id: 1,
        fullName: 1,
        role: 1,
        profileImage:1,
      }
    )
      .sort({ fullName: 1 })
      .limit(5)
      .lean();

    let responseData = users;

    if (role === "Child" && therapistId) {
      const assignments = await TherapistAssignment.find({
        therapistId,
      }).select("childIds").lean();

      const assignedSet = new Set(
        assignments.flatMap((a) => (a.childIds || []).map((id) => id.toString()))
      );

      responseData = users.map((u) => ({
        ...u,
        isAssigned: assignedSet.has(u._id.toString()),
      }));
    }
    if (role === "Therapist" && users.length) {
      const rows = await TherapistAssignment.find(
        {
          therapistId: { $in: users.map((u) => u._id) },
          specialty: { $exists: true, $ne: "" },
        },
        { therapistId: 1, specialty: 1 }
      ).lean();

      const map = new Map();
      const allSvcIds = new Set();
      const allLabels = new Set();
      for (const r of rows) {
        const key = String(r.therapistId);
        const spec = String(r.specialty || "").trim();
        if (!spec) continue;
        if (!map.has(key)) map.set(key, new Set());
        map.get(key).add(spec);
        if (mongoose.isValidObjectId(spec)) allSvcIds.add(spec);
        else allLabels.add(spec);
      }

      const orConds = [];
      if (allSvcIds.size) orConds.push({ _id: { $in: [...allSvcIds] } });
      if (allLabels.size) {
        orConds.push({
          label: {
            $in: [...allLabels].map(
              (lbl) => new RegExp(`^${lbl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i")
            ),
          },
        });
      }

      const multiSvcs = orConds.length
        ? await Service.find({
            isActive: { $ne: false },
            allowMultipleChildren: true,
            $or: orConds,
          })
            .select("_id label")
            .lean()
        : [];
      const multiIdSet = new Set(multiSvcs.map((s) => String(s._id)));
      const multiLabelToId = new Map(
        multiSvcs
          .filter((s) => s.label)
          .map((s) => [String(s.label).trim().toLowerCase(), String(s._id)])
      );

      responseData = users.map((u) => {
        const specs = [...(map.get(String(u._id)) || [])];
        const multiIds = [
          ...new Set(
            specs
              .map((spec) =>
                multiIdSet.has(spec)
                  ? spec
                  : multiLabelToId.get(spec.toLowerCase()) || null
              )
              .filter(Boolean)
          ),
        ];
        return {
          ...u,
          speciality: specs,
          allowMultipleChildren: multiIds.length > 0,
          multiChildServiceIds: multiIds,
        };
      });
    }

    return res.status(200).json({
      success: true,
      count: responseData.length,
      data: responseData,
    });
  } catch (error) {
    console.log("Get Users By Role Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch users.",
      error: error.message,
    });
  }
};

exports.getParents = async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(parseInt(req.query.limit, 10) || 5, 50);
    const search = (req.query.search || "").trim();
    if (req.query.type === "cnic") {
      const cnic = req.query.cnic || "";

      const parent = await User.findOne({
        role: "Child",
        fatherCnic: cnic,
        fatherName: { $nin: ["", null] },
      }).select("fatherName fatherCnic");

      return res.status(200).json({
        success: true,
        cnic,
        data: parent
          ? {
              parentName: parent.fatherName,
              parentCnic: parent.fatherCnic,
            }
          : null,
      });
    }
    const match = {
      role: "Child",
      fatherName: { $nin: ["", null] },
      fatherCnic: { $nin: ["", null] },
    };
    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      match.$or = [{ fullName: regex }, { fatherName: regex }, { fatherCnic: regex }];
    }

    const rows = await User.aggregate([
      { $match: match },
      {
        $group: {
          _id: "$fatherCnic",
          parentName: { $first: "$fatherName" },
          childCount: { $sum: 1 },
        },
      },
      { $sort: { parentName: 1, _id: 1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit + 1 },
    ]);

    return res.status(200).json({
      success: true,
      data: rows.slice(0, limit).map((r) => ({
        parentName: r.parentName,
        parentCnic: r._id,
        childCount: r.childCount,
      })),
      hasMore: rows.length > limit,
    });
  } catch (error) {
    console.error("Get Parents Error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch parents." });
  }
};
