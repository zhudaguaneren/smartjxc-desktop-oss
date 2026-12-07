import React from 'react';
import { Typography } from 'antd';
import { ArrowRightOutlined } from '@ant-design/icons';
import { motion } from 'framer-motion';
import { businessFlowGroups } from '../data';
import './ArchitectureSection.css';

const { Text, Title } = Typography;

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.4 } },
};

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.1 },
  },
};

const ArchitectureSection: React.FC = () => {
  return (
    <motion.div
      className="architecture-section"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      <motion.div className="arch-header" variants={itemVariants}>
        <Title level={3} className="arch-title">核心业务闭环</Title>
        <Text className="arch-subtitle">Business Workflow Overview</Text>
        <div className="arch-divider" />
        <Text className="arch-desc">
          围绕采购、销售、库存、财务、报价和送货等关键环节，帮助企业把经营流程衔接起来，提升协同效率与管理清晰度。
        </Text>
      </motion.div>

      <div className="business-flow-grid">
        <Text className="flow-pattern-sample">报价 → 销售 → 送货 → 收款</Text>
        <Text className="flow-pattern-sample">采购 → 入库 → 库存 → 付款</Text>
        {businessFlowGroups.map((group) => (
          <motion.div className="flow-card" variants={itemVariants} key={group.title}>
            <Text className="flow-card-title">{group.title}</Text>
            <div className="flow-path">
              {group.flow.split(' → ').map((step, index, steps) => (
                <React.Fragment key={`${group.title}-${step}`}>
                  <span className="flow-step">{step}</span>
                  {index < steps.length - 1 && <ArrowRightOutlined className="flow-arrow" />}
                </React.Fragment>
              ))}
            </div>
            <Text className="flow-card-desc">{group.description}</Text>
          </motion.div>
        ))}
      </div>
    </motion.div>
  );
};

export default ArchitectureSection;
